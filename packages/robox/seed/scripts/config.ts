/**
 * The Ro/Box collections and their schemas. Field labels matter: the CMS's field rules
 * (`packages/private/document/src/field-rules.ts`) and the website find fields by label.
 */
type PropertyType =
  "text" | "number" | "checkbox" | "date" | "url" | "select" | "multi-select" | "file" | "image";
type BlockType = (typeof ALL_BLOCKS)[number];
type ContentNode = { type: string; attrs?: Record<string, unknown>; content?: ContentNode[] };
type SchemaField =
  | {
      id: string;
      kind: "property";
      label: string;
      type: PropertyType;
      initialValue: string | boolean | string[];
      options: string[];
      optional?: boolean;
    }
  | {
      id: string;
      kind: "fragment";
      label: string;
      allowedBlocks: BlockType[];
      initialContent: ContentNode[];
      optional?: boolean;
    };
type FieldSpec = SchemaField extends infer T
  ? T extends SchemaField
    ? Omit<T, "id">
    : never
  : never;
interface RootCollection {
  name: string;
  slugPath: string;
  fields: FieldSpec[];
}

const ALL_BLOCKS = [
  "heading",
  "blockquote",
  "bulletList",
  "orderedList",
  "taskList",
  "horizontalRule",
  "codeBlock",
  "table",
  "element",
  "image"
] as const;

const text = (label: string, optional = false): FieldSpec => ({
  kind: "property",
  label,
  type: "text",
  initialValue: "",
  options: [],
  ...(optional ? { optional } : {})
});
const optional = (type: "url" | "file", label: string): FieldSpec => ({
  kind: "property",
  label,
  type,
  initialValue: "",
  options: [],
  optional: true
});
const body = (optional = false): FieldSpec => ({
  kind: "fragment",
  label: "Body",
  allowedBlocks: [...ALL_BLOCKS],
  initialContent: [{ type: "paragraph" }],
  ...(optional ? { optional } : {})
});

/**
 * Resources and Community entries: Kind picks Body (article) or File (a PDF, PPTX or DOCX). Either
 * kind has an Author, Organisation and Thumbnail, which may be empty.
 */
const ITEM_FIELDS: FieldSpec[] = [
  {
    kind: "property",
    label: "Kind",
    type: "select",
    initialValue: "article",
    options: ["article", "file"]
  },
  text("Description"),
  // On every entry, so editors see them, but they can be left empty.
  text("Author"),
  text("Organisation"),
  { kind: "property", label: "Thumbnail", type: "image", initialValue: "", options: [] },
  // Kind adds whichever of these the entry needs.
  optional("file", "File"),
  body(true)
];
/** Each group is a sub-collection, with its items as entries. */
const RESOURCES: RootCollection = {
  name: "Resources",
  slugPath: "/resources",
  fields: ITEM_FIELDS
};
/** One entry per group, named by the group's slug: how the website shows the group. */
const RESOURCE_GROUPS: RootCollection = {
  name: "Resource Groups",
  slugPath: "/resource-groups",
  fields: [
    text("Title"),
    text("Tag"),
    text("Blurb"),
    {
      kind: "property",
      label: "Accent",
      type: "select",
      initialValue: "blue",
      options: ["red", "yellow", "green", "blue"]
    }
  ]
};
/**
 * Printed `/api/redirect/<slug>` links. The entry name is an editor label; Slug is the public slug,
 * so retitling never moves a link. Destination picks which of File, Resource or URL is used.
 */
const SHORT_LINKS: RootCollection = {
  name: "Short Links",
  slugPath: "/short-links",
  fields: [
    text("Slug"),
    {
      kind: "property",
      label: "Destination",
      type: "select",
      initialValue: "file",
      options: ["file", "resource", "url"]
    },
    optional("file", "File"),
    // An `entry:ent_…` link to a published resource, picked in the editor.
    text("Resource", true),
    optional("url", "URL"),
    // Where it's printed, e.g. "Box lid, v2 kit". Editor-only; never served.
    text("Note", true)
  ]
};
/** The website's Community page, separate from Resources: items as entries, no groups. */
const COMMUNITY: RootCollection = {
  name: "Community",
  slugPath: "/community",
  fields: ITEM_FIELDS
};
const ROOT_COLLECTIONS = [RESOURCES, RESOURCE_GROUPS, SHORT_LINKS, COMMUNITY];

/** Created in this order, which is the order the website shows them in. */
const SEED_GROUPS = [
  {
    slug: "lesson-plans",
    title: "Lesson Plans",
    tag: "Teach",
    blurb: "Classroom-ready lessons for teaching robotics and coding with Ro/Box.",
    accent: "red"
  },
  {
    slug: "instructions",
    title: "Instructions",
    tag: "Set up",
    blurb: "Assembling, connecting and looking after your Ro/Box.",
    accent: "yellow"
  },
  {
    slug: "python-guides",
    title: "Python Guides",
    tag: "Learn",
    blurb: "Short, hands-on lessons that teach Python by making your robot do things.",
    accent: "green"
  }
];

/** Editors edit and save; publishers also publish. Members are added with `pnpm user:create`. */
const SEED_ROLES = [
  { name: "Editor", permissions: ["content"] },
  { name: "Publisher", permissions: ["content", "publishing"] }
] as const;

export {
  COMMUNITY,
  RESOURCE_GROUPS,
  RESOURCES,
  ROOT_COLLECTIONS,
  SEED_GROUPS,
  SEED_ROLES,
  SHORT_LINKS
};
export type { FieldSpec, RootCollection, SchemaField };
