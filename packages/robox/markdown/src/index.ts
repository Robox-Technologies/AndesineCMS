import { element } from "@andesine/converters";
import { createMarkdownConverter, type MarkdownNode } from "@andesine/converters/markdown";
import type { Blockquote, Paragraph, PhrasingContent, RootContent } from "mdast";

/**
 * Ro/Box Markdown: GFM plus the dialect the website's `roboxDocs` pipeline renders.
 *
 * - `> [!TIP] Title` / `> [!WARNING]` / `> [!TRY]` blockquotes ⇄ `<Callout type title>` elements
 * - ```` ```python title="demo.py" ```` ⇄ code blocks with `language` and `title` (built in)
 * - ```` ```output ```` ⇄ code blocks with `language: "output"` (built in)
 */

interface ContentNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ContentNode[];
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  text?: string;
}

const CALLOUT_ELEMENT = "Callout";
const CALLOUT_TYPES = ["tip", "warning", "try"] as const;
const CALLOUT_DEFAULT_TITLES: Record<CalloutType, string> = {
  tip: "Tip",
  warning: "Watch out",
  try: "Try it"
};
const OUTPUT_LANGUAGE = "output";
// `[!TIP]`, then an optional title up to the end of the line.
const CALLOUT_MARKER = /^\[!(TIP|WARNING|TRY)\][ \t]*([^\n]*)(?:\n|$)/i;
const SITE_ORIGINS = [/^https?:\/\/(?:www\.)?robox\.com\.au(?=\/|$|\?|#)/i];

type CalloutType = (typeof CALLOUT_TYPES)[number];

interface ExportOptions {
  /** Absolute URL for an image node (asset IDs → stable adapter URLs). */
  imageURL?: (node: ContentNode) => string | Promise<string>;
  /** Rewrite a link href, e.g. a file-asset link to its absolute download URL. Runs after site-URL rewriting. */
  resolveLink?: (href: string) => string | Promise<string>;
}
interface ImportOptions {
  /** Resolve an image URL to an Andesine asset ID. Defaults to the URL itself, for tests and normalising. */
  imageAssetID?: (image: { url: string; alt: string; title?: string }) => string | Promise<string>;
  /** Wrap the imported blocks in this named fragment, e.g. the Resource schema's `Body`. */
  targetFragment?: string;
}

const isCalloutType = (value: unknown): value is CalloutType => {
  return typeof value === "string" && (CALLOUT_TYPES as readonly string[]).includes(value);
};
/** Internal links must be site paths, not full robox.com.au URLs. */
const toSitePath = (href: string): string => {
  for (const origin of SITE_ORIGINS) {
    if (origin.test(href)) return href.replace(origin, "") || "/";
  }

  return href;
};
const calloutMarker = (type: CalloutType, title: unknown): string => {
  const text = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";

  return `[!${type.toUpperCase()}]${text ? ` ${text}` : ""}`;
};
const converter = createMarkdownConverter({
  title: "omit",
  properties: "omit",
  encode: {
    elements: {
      [CALLOUT_ELEMENT]: async (node, context) => {
        const props = (node.attrs?.props ?? {}) as Record<string, unknown>;
        const type = isCalloutType(props.type) ? props.type : "tip";
        const body = ((await context.children(node)) as RootContent[]).filter(
          (block) => block.type !== "paragraph" || block.children.length > 0
        );
        const marker = calloutMarker(type, props.title);
        const [first, ...rest] = body;
        // The marker line and the first paragraph share one paragraph, GitHub-style:
        // > [!TIP] Title
        // > Body text
        const head: Paragraph =
          first?.type === "paragraph"
            ? {
                type: "paragraph",
                children: [{ type: "html", value: `${marker}\n` }, ...first.children]
              }
            : { type: "paragraph", children: [{ type: "html", value: marker }] };
        const children = first?.type === "paragraph" ? [head, ...rest] : [head, ...body];

        return { type: "blockquote", children } as Blockquote;
      }
    }
  },
  decode: {
    nodes: {
      blockquote: async (node, context) => {
        const quote = node as Blockquote;
        const [first, ...rest] = quote.children;
        const lead = first?.type === "paragraph" ? first.children[0] : undefined;
        const match = lead?.type === "text" ? CALLOUT_MARKER.exec(lead.value) : null;

        if (!match || first?.type !== "paragraph" || lead?.type !== "text") {
          return { type: "blockquote", content: await context.children(quote.children) };
        }

        const type = match[1]!.toLowerCase() as CalloutType;
        const title = match[2]!.trim();
        const remainder = lead.value.slice(match[0].length);
        const leadChildren: PhrasingContent[] = [
          ...(remainder ? [{ ...lead, value: remainder }] : []),
          ...first.children.slice(1)
        ];
        // A hard break straight after the marker line belongs to the marker.
        if (leadChildren[0]?.type === "break") leadChildren.shift();

        const blocks: MarkdownNode[] = [
          ...(leadChildren.length ? [{ ...first, children: leadChildren }] : []),
          ...rest
        ];
        const content = await context.children(blocks);

        return element(
          CALLOUT_ELEMENT,
          title ? { type, title } : { type },
          content.length ? content : [{ type: "paragraph" }],
          false
        );
      }
    }
  }
});
const rewriteLinks = async (
  node: ContentNode,
  resolveLink: (href: string) => string | Promise<string>
): Promise<ContentNode> => {
  const marks = node.marks
    ? await Promise.all(
        node.marks.map(async (mark) => {
          if (mark.type !== "link" || typeof mark.attrs?.href !== "string") return mark;

          return { ...mark, attrs: { ...mark.attrs, href: await resolveLink(mark.attrs.href) } };
        })
      )
    : undefined;
  const content = node.content
    ? await Promise.all(node.content.map((child) => rewriteLinks(child, resolveLink)))
    : undefined;

  return { ...node, ...(marks ? { marks } : {}), ...(content ? { content } : {}) };
};
/** Wrap body blocks (a fragment's content, or a list of blocks) as a document the converter accepts. */
const asDocument = (content: ContentNode | ContentNode[]): ContentNode => {
  if (Array.isArray(content)) return { type: "doc", content };
  if (content.type === "doc") return content;
  if (content.type === "fragment") return { type: "doc", content: content.content ?? [] };

  return { type: "doc", content: [content] };
};

/**
 * Export Andesine content as Ro/Box Markdown. Accepts an entry document (title and properties are
 * omitted, fragments unwrapped), a fragment node, or a list of blocks.
 */
const toRoboxMarkdown = async (
  content: ContentNode | ContentNode[],
  options: ExportOptions = {}
): Promise<string> => {
  const resolveLink = async (href: string) => {
    const path = toSitePath(href);

    return options.resolveLink ? options.resolveLink(path) : path;
  };
  const document = await rewriteLinks(asDocument(content), resolveLink);
  const markdown = await converter.encode(document, {
    ...(options.imageURL ? { imageURL: options.imageURL } : {})
  });

  return markdown.endsWith("\n") ? markdown : `${markdown}\n`;
};
/** Import Ro/Box Markdown (body only, no frontmatter or title) as an Andesine fragment document. */
const fromRoboxMarkdown = async (
  markdown: string,
  options: ImportOptions = {}
): Promise<ContentNode> => {
  return converter.decode(markdown, {
    document: "fragment",
    imageAssetID: options.imageAssetID ?? ((image) => image.url),
    ...(options.targetFragment ? { targetFragment: options.targetFragment } : {})
  });
};
/** Re-serialise Markdown through the same parser and printer, so formatting-only differences vanish. */
const normalizeRoboxMarkdown = async (markdown: string): Promise<string> => {
  return toRoboxMarkdown(
    await fromRoboxMarkdown(markdown, { imageAssetID: (image) => image.url }),
    {
      imageURL: (node) => String(node.attrs?.assetID ?? "")
    }
  );
};

export {
  CALLOUT_DEFAULT_TITLES,
  CALLOUT_ELEMENT,
  CALLOUT_TYPES,
  OUTPUT_LANGUAGE,
  fromRoboxMarkdown,
  normalizeRoboxMarkdown,
  toRoboxMarkdown,
  toSitePath
};
export type { CalloutType, ContentNode, ExportOptions, ImportOptions };
