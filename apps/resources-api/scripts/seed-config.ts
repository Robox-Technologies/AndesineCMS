import type { ContentNode } from "@robox/resources-markdown";

type SchemaField =
  | {
      id: string;
      kind: "property";
      label: string;
      type: "text" | "number" | "checkbox" | "date" | "url" | "select" | "multi-select" | "file";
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
type BlockType = (typeof ALL_BLOCKS)[number];
type FieldSpec = SchemaField extends infer T
  ? T extends SchemaField
    ? Omit<T, "id">
    : never
  : never;

const RESOURCES = { name: "Resources", slugPath: "/resources" };
const GROUPS = { name: "Resource Groups", slugPath: "/resource-groups" };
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
const RESOURCE_FIELDS: FieldSpec[] = [
  {
    kind: "property",
    label: "Kind",
    type: "select",
    initialValue: "article",
    options: ["article", "file"]
  },
  { kind: "property", label: "Description", type: "text", initialValue: "", options: [] },
  // An uploaded PDF, PPTX or DOCX; its value is the asset ID.
  { kind: "property", label: "File", type: "file", initialValue: "", options: [], optional: true },
  {
    kind: "fragment",
    label: "Body",
    allowedBlocks: [...ALL_BLOCKS],
    initialContent: [{ type: "paragraph" }],
    optional: true
  }
];
const GROUP_FIELDS: FieldSpec[] = [
  { kind: "property", label: "Title", type: "text", initialValue: "", options: [] },
  { kind: "property", label: "Tag", type: "text", initialValue: "", options: [] },
  { kind: "property", label: "Blurb", type: "text", initialValue: "", options: [] },
  {
    kind: "property",
    label: "Accent",
    type: "select",
    initialValue: "blue",
    options: ["red", "yellow", "green", "blue"]
  }
];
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

/** §7: editors edit and save; publishers also publish. Members are added with `pnpm user:create`. */
const SEED_ROLES = [
  { name: "Editor", permissions: ["content"] },
  { name: "Publisher", permissions: ["content", "publishing"] }
] as const;

export { ALL_BLOCKS, GROUP_FIELDS, GROUPS, RESOURCE_FIELDS, RESOURCES, SEED_GROUPS, SEED_ROLES };
export type { BlockType, FieldSpec, SchemaField };
