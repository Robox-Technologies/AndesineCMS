/**
 * The old Payload CMS's "Teacher Resources" and "Student Resources" items and its `redirects`
 * (printed short links), for the seed.
 *
 * API shape: the website's `src/utils/server/cms.server.ts` (`/api/content?pagination=false&depth=1`).
 * Article bodies are Lexical JSON; `lexicalToMarkdown` mirrors the website's `lexicalToHtml`,
 * which covers the node types the old CMS used.
 */

type UploadRef = string | { url?: string; alt?: string; filename?: string; mimeType?: string };

interface PayloadItem {
  id: string;
  type: "article" | "resource";
  slug?: string;
  previewTitle: string;
  articleTitle?: string;
  description?: string;
  content?: unknown;
  File?: UploadRef | null;
  status: string;
  location: string;
  createdAt: string;
}
interface LexicalNode {
  type?: string;
  tag?: string;
  text?: string;
  format?: number | string;
  listType?: string;
  checked?: boolean;
  language?: string;
  url?: string;
  fields?: { url?: string; linkType?: string };
  value?: UploadRef | null;
  children?: LexicalNode[];
}
interface ImportItem {
  sourceID: string;
  group: string;
  title: string;
  description: string;
  kind: "article" | "file";
  /** Articles: Ro/Box Markdown. */
  markdown?: string;
  /** Files: absolute URL of the download. */
  fileURL?: string;
  warnings: string[];
}

interface PayloadRedirect {
  id: string;
  slug?: string;
  destination?: UploadRef | null;
}
interface ImportLink {
  sourceID: string;
  /** Kept exactly: it's printed on packaging. */
  slug: string;
  /** Absolute URL of the destination file, when it still exists. */
  fileURL: string | null;
}

/** Old CMS location → resource group slug. Newsletter items stay where they are. */
const LOCATION_GROUPS: Record<string, string> = {
  "Teacher Resources": "lesson-plans",
  "Student Resources": "instructions"
};
/** Lexical's TextNode format bitmask. */
const FORMAT = {
  bold: 1,
  italic: 2,
  strikethrough: 4,
  underline: 8,
  code: 16,
  subscript: 32,
  superscript: 64
} as const;

const absolute = (url: string | undefined, cmsURL: string): string | null => {
  if (!url) return null;

  return /^https?:\/\//.test(url) ? url : new URL(url, cmsURL).toString();
};
/** Markdown punctuation in plain text, escaped so it stays text. */
const escapeText = (text: string): string => text.replace(/([\\`*_[\]<>])/g, "\\$1");
/** Escapes what would start a block at the beginning of a line, e.g. `# `, `- `, `1. `. */
const escapeLineStart = (line: string): string => {
  return line.replace(/^(\s*)(#{1,6}\s|[-+]\s|>)/, "$1\\$2").replace(/^(\s*\d+)([.)]\s)/, "$1\\$2");
};

const lexicalToMarkdown = (content: unknown, cmsURL: string) => {
  const warnings = new Set<string>();
  const root = (content as { root?: LexicalNode } | null)?.root;

  const inline = (nodes: LexicalNode[] = []): string => nodes.map(renderInline).join("");
  const renderText = (node: LexicalNode): string => {
    const text = node.text ?? "";
    const format = typeof node.format === "number" ? node.format : 0;

    if (format & (FORMAT.underline | FORMAT.subscript | FORMAT.superscript))
      warnings.add("Underline, subscript and superscript were dropped");
    if (!text) return "";
    if (format & FORMAT.code) {
      const fence = text.includes("`") ? "``" : "`";

      return `${fence}${text}${fence}`;
    }

    // Emphasis can't start or end with a space, so keep surrounding spaces outside the markers.
    const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    let marked = escapeText(middle!);

    if (!marked) return text;
    if (format & FORMAT.strikethrough) marked = `~~${marked}~~`;
    if (format & FORMAT.italic) marked = `_${marked}_`;
    if (format & FORMAT.bold) marked = `**${marked}**`;

    return `${before}${marked}${after}`;
  };
  const renderInline = (node: LexicalNode): string => {
    switch (node.type) {
      case "text":
        return renderText(node);
      case "linebreak":
        return "\\\n";
      case "tab":
        return " ";
      case "link":
      case "autolink": {
        const href = node.fields?.url ?? node.url;
        const text = inline(node.children);

        if (!href) {
          warnings.add("A link with no URL (e.g. to another CMS document) was kept as text");
          return text;
        }
        return `[${text}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
      }
      case "upload":
        return renderUpload(node);
      default:
        if (node.type) warnings.add(`Unsupported inline node "${node.type}" kept as text`);
        return inline(node.children);
    }
  };
  const renderUpload = (node: LexicalNode): string => {
    const value = node.value;
    const url = value && typeof value === "object" ? absolute(value.url, cmsURL) : null;

    if (!url || !value || typeof value !== "object") {
      warnings.add("An upload whose file is gone was dropped");
      return "";
    }
    if (value.mimeType && !value.mimeType.startsWith("image/")) {
      warnings.add(`"${value.filename ?? url}" is linked, not uploaded; upload it to the entry`);
      return `[${escapeText(value.filename ?? "Download")}](${url})`;
    }
    if (!value.alt) warnings.add("An image has no alt text");

    return `![${escapeText(value.alt ?? "")}](${url})`;
  };
  const renderList = (node: LexicalNode): string => {
    let number = 1;

    return (node.children ?? [])
      .map((item) => {
        const nested = (item.children ?? []).filter((child) => child.type === "list");
        const text = inline((item.children ?? []).filter((child) => child.type !== "list"));
        const marker =
          node.listType === "number"
            ? `${number++}.`
            : node.listType === "check"
              ? `- [${item.checked ? "x" : " "}]`
              : "-";
        const indent = " ".repeat(node.listType === "number" ? marker.length + 1 : 2);
        const children = nested.map((list) =>
          renderList(list)
            .split("\n")
            .map((line) => (line ? `${indent}${line}` : line))
            .join("\n")
        );

        // A list item that only holds a nested list (Lexical's indent) has no text of its own.
        if (!text.trim() && children.length) return children.join("\n");

        return [`${marker} ${text}`, ...children].join("\n");
      })
      .join("\n");
  };
  const renderBlock = (node: LexicalNode): string => {
    switch (node.type) {
      case "paragraph":
        return inline(node.children).split("\n").map(escapeLineStart).join("\n");
      case "heading": {
        // The entry name is the page's H1, so body headings start at H2.
        const level = Math.min(Math.max(Number(node.tag?.slice(1)) || 2, 2), 6);

        return `${"#".repeat(level)} ${inline(node.children)}`;
      }
      case "list":
        return renderList(node);
      case "quote":
        return inline(node.children)
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
      case "code": {
        const code = (node.children ?? [])
          .map((child) => (child.type === "linebreak" ? "\n" : (child.text ?? "")))
          .join("");
        const fence = code.includes("```") ? "````" : "```";

        return `${fence}${node.language ?? ""}\n${code}\n${fence}`;
      }
      case "horizontalrule":
        return "---";
      case "upload":
        return renderUpload(node);
      default:
        warnings.add(`Unsupported block "${node.type ?? "unknown"}" kept as text`);
        return inline(node.children);
    }
  };

  const markdown = (root?.children ?? [])
    .map(renderBlock)
    .filter((block) => block.trim())
    .join("\n\n");

  return { markdown: markdown ? `${markdown}\n` : "", warnings: [...warnings] };
};

/** Published items in the two resource locations, mapped for import. */
const loadPayloadItems = async (cmsURL: string): Promise<ImportItem[]> => {
  const response = await fetch(new URL("/api/content?pagination=false&depth=1", cmsURL));

  if (!response.ok) throw new Error(`Old CMS responded ${response.status}`);

  const { docs } = (await response.json()) as { docs: PayloadItem[] };

  return docs.flatMap((item): ImportItem[] => {
    const group = LOCATION_GROUPS[item.location];

    if (!group || item.status !== "published") return [];

    const title = (item.articleTitle || item.previewTitle || item.slug || item.id).trim();
    const base = {
      sourceID: item.id,
      group,
      title,
      description: (item.description ?? "").trim()
    };

    if (item.type === "resource") {
      const fileURL =
        item.File && typeof item.File === "object" ? absolute(item.File.url, cmsURL) : null;

      return [
        {
          ...base,
          kind: "file",
          ...(fileURL ? { fileURL } : {}),
          warnings: fileURL ? [] : ["The download's file is gone"]
        }
      ];
    }

    const { markdown, warnings } = lexicalToMarkdown(item.content, cmsURL);

    return [{ ...base, kind: "article", markdown, warnings }];
  });
};

/** Map the old CMS's `redirects` docs to links; slugs are kept as they are, even invalid ones. */
const toImportLinks = (docs: PayloadRedirect[], cmsURL: string): ImportLink[] => {
  return docs.map((doc) => ({
    sourceID: doc.id,
    slug: doc.slug ?? "",
    fileURL:
      doc.destination && typeof doc.destination === "object"
        ? absolute(doc.destination.url, cmsURL)
        : null
  }));
};
/** Every redirect in the old CMS (they have no drafts: all are live). */
const loadPayloadRedirects = async (cmsURL: string): Promise<ImportLink[]> => {
  const response = await fetch(new URL("/api/redirects?pagination=false&depth=1", cmsURL));

  if (!response.ok) throw new Error(`Old CMS redirects responded ${response.status}`);

  const { docs } = (await response.json()) as { docs: PayloadRedirect[] };

  return toImportLinks(docs, cmsURL);
};

export {
  LOCATION_GROUPS,
  lexicalToMarkdown,
  loadPayloadItems,
  loadPayloadRedirects,
  toImportLinks
};
export type { ImportItem, ImportLink, PayloadItem, PayloadRedirect };
