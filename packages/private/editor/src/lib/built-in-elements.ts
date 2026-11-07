import type {
  ElementPropsSchema,
  ElementViewDescription,
  ElementViewOption,
  ElementViewRenderer,
  ElementViews,
  SnippetOption
} from "#editor/client-types";
import { CALLOUTS, calloutRenderer } from "#editor/ui/views/element-view/callout-view";

interface BuiltInElement {
  renderer: ElementViewRenderer;
  schema: ElementPropsSchema;
  description: ElementViewDescription;
  option: ElementViewOption;
}

/** The slash menu group of the built-in Ro/Box blocks. */
const BUILT_IN_CATEGORY = "Ro/Box";
const BUILT_IN_ELEMENTS: Record<string, BuiltInElement> = {
  callout: {
    renderer: calloutRenderer,
    schema: [
      {
        name: "type",
        type: "string",
        title: "Type",
        enum: ["tip", "warning", "try"],
        control: "toggle",
        default: "tip"
      },
      {
        name: "title",
        type: "string",
        title: "Title",
        description: "Optional; empty shows Tip, Watch out or Try it",
        control: "input",
        default: ""
      }
    ],
    description: {
      content: true,
      rejects: { elements: ["Callout"] },
      props: { type: "tip", title: "" }
    },
    option: {
      element: "Callout",
      label: "Callout",
      description: "A Tip, Watch out or Try it box",
      icon: "i-lucide:message-square-quote",
      selfClosing: false,
      props: { type: "tip", title: "" },
      category: BUILT_IN_CATEGORY
    }
  }
};
const callout = (type: keyof typeof CALLOUTS): SnippetOption => ({
  id: `built-in:${type}`,
  label: CALLOUTS[type].label,
  description: `A ${CALLOUTS[type].label} callout`,
  icon: CALLOUTS[type].icon,
  category: BUILT_IN_CATEGORY,
  content: [
    {
      type: "element",
      attrs: { name: "Callout", props: { type, title: "" }, selfClosing: false },
      content: [{ type: "paragraph" }]
    }
  ]
});
const BUILT_IN_SNIPPETS: SnippetOption[] = [
  callout("tip"),
  callout("warning"),
  callout("try"),
  {
    id: "built-in:output",
    label: "Output",
    description: "What the program prints; put it straight after a code block",
    icon: "i-lucide:terminal",
    category: BUILT_IN_CATEGORY,
    content: [{ type: "codeBlock", attrs: { language: "output", title: null } }]
  }
];

/**
 * Adds the editor's built-in element views and slash items to the extension views, so they work
 * in every workspace, with or without extensions. An extension's view of the same element wins.
 */
const withBuiltInElementViews = (views?: ElementViews): ElementViews => {
  const builtIn = (name: string): BuiltInElement | undefined => {
    return BUILT_IN_ELEMENTS[name.toLowerCase()];
  };
  const extensionView = (name: string, ancestors: string[]) => views?.resolve(name, ancestors);

  return {
    resolve(name, ancestors) {
      return extensionView(name, ancestors) ?? builtIn(name)?.renderer ?? null;
    },
    schema(name, ancestors) {
      if (extensionView(name, ancestors)) return views!.schema(name, ancestors);

      return builtIn(name)?.schema ?? views?.schema(name, ancestors) ?? null;
    },
    describe(name, ancestors) {
      if (extensionView(name, ancestors)) return views!.describe(name, ancestors);

      return builtIn(name)?.description ?? views?.describe(name, ancestors) ?? null;
    },
    parents(name) {
      return views?.parents(name) ?? null;
    },
    list() {
      const options = views?.list() ?? [];
      const overridden = new Set(options.map(({ element }) => element.toLowerCase()));
      const builtIns = Object.entries(BUILT_IN_ELEMENTS)
        .filter(([name]) => !overridden.has(name))
        .map(([, { option }]) => option);

      return [...builtIns, ...options];
    },
    snippets() {
      return [...BUILT_IN_SNIPPETS, ...(views?.snippets?.() ?? [])];
    }
  };
};

export { BUILT_IN_CATEGORY, withBuiltInElementViews };
