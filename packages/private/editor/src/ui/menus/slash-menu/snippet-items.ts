import { createRef } from "@andesine/components";
import type { SnippetOption } from "#editor/client-types";
import { categoryLabel, normalizeCategory } from "#editor/lib/labels";
import { formatElement, type ElementData } from "@andesine/document";
import type { JSONContent } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";
import type { SlashMenuItem } from "./component";

/** Elements get their tag source from their attributes, as `insertElement` sets it. */
const withElementSources = (nodes: JSONContent[]): JSONContent[] => {
  return nodes.map((node) => {
    const content = node.content && withElementSources(node.content);

    if (node.type !== "element" || typeof node.attrs?.name !== "string") {
      return content ? { ...node, content } : node;
    }

    const data: ElementData = {
      name: node.attrs.name,
      props: (node.attrs.props ?? {}) as ElementData["props"],
      selfClosing: Boolean(node.attrs.selfClosing ?? !content?.length)
    };

    return {
      ...node,
      attrs: { ...node.attrs, ...data, source: formatElement(data) },
      ...(content ? { content } : {})
    };
  });
};
const createSnippetItems = (options: SnippetOption[]): SlashMenuItem[] => {
  return options.map((option) => {
    const [first] = option.content;
    const category = normalizeCategory(option.category);
    const element =
      first?.type === "element" && typeof first.attrs?.name === "string"
        ? first.attrs.name
        : undefined;

    return {
      label: option.label,
      description: option.description,
      icon: option.icon ?? "i-lucide:square-plus",
      group: category ? categoryLabel(category) : "Elements",
      schemaKind: "block",
      schemaBlockType: first?.type ?? "paragraph",
      element,
      ref: createRef<HTMLElement | null>(null),
      command({ editor, range }) {
        const $from = editor.state.doc.resolve(range.from);
        const start = $from.before();
        const container = $from.node($from.depth - 1);
        // A paragraph after the block when it would be last, e.g. in a fragment, so typing can go on.
        const isLast = $from.index($from.depth - 1) === container.childCount - 1;
        const content = withElementSources(option.content);

        return editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent(isLast ? [...content, { type: "paragraph" }] : content)
          .command(({ tr }) => {
            // Into the new block's first text, e.g. the callout's paragraph.
            tr.setSelection(
              Selection.near(tr.doc.resolve(Math.min(start + 1, tr.doc.content.size)))
            );
            return true;
          })
          .run();
      }
    };
  });
};

export { createSnippetItems };
