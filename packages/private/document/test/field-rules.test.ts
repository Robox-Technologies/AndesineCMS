import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getEntryFieldStates,
  getFieldProblems,
  getFieldRuleOutcome,
  getFieldRules,
  slugify,
  type RuleSchemaField
} from "../src/field-rules";
import type { ContentNode } from "../src/types";

const RESOURCE_FIELDS: RuleSchemaField[] = [
  { id: "kind", kind: "property", label: "Kind", type: "select", options: ["article", "file"] },
  { id: "description", kind: "property", label: "Description", type: "text", options: [] },
  { id: "file", kind: "property", label: "File", type: "file", options: [] },
  { id: "body", kind: "fragment", label: "Body" }
];
const LINK_FIELDS: RuleSchemaField[] = [
  { id: "slug", kind: "property", label: "Slug", type: "text", options: [] },
  {
    id: "destination",
    kind: "property",
    label: "Destination",
    type: "select",
    options: ["file", "resource", "url"]
  },
  { id: "file", kind: "property", label: "File", type: "file", options: [] },
  { id: "resource", kind: "property", label: "Resource", type: "text", options: [] },
  { id: "url", kind: "property", label: "URL", type: "url", options: [] },
  { id: "note", kind: "property", label: "Note", type: "text", options: [] }
];
const property = (id: string, value: unknown): ContentNode => ({
  type: "property",
  attrs: { schemaFieldID: id, value }
});
const body = (text: string): ContentNode => ({
  type: "fragment",
  attrs: { schemaFieldID: "body" },
  content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : undefined }]
});
const doc = (...content: ContentNode[]): ContentNode => ({
  type: "doc",
  content: [{ type: "title" }, ...content]
});
const problems = (fields: RuleSchemaField[], document: ContentNode) => {
  return getFieldProblems(fields, getEntryFieldStates(document)).map(({ fieldID, code }) => {
    return `${fieldID}:${code}`;
  });
};

void test("Kind selects Body for articles and File for files", () => {
  const rules = getFieldRules(RESOURCE_FIELDS);
  const article = getFieldRuleOutcome(rules, new Map([["kind", "article"]]));
  const file = getFieldRuleOutcome(rules, new Map([["kind", "file"]]));

  assert.deepEqual([...article.required], ["body"]);
  assert.deepEqual([...article.excluded], ["file"]);
  assert.deepEqual([...file.required], ["file"]);
  assert.deepEqual([...file.excluded], ["body"]);
});

void test("schemas without the rule's fields don't follow it", () => {
  assert.equal(getFieldRules(RESOURCE_FIELDS.filter(({ id }) => id !== "body")).length, 0);
  assert.equal(
    getFieldRules([{ id: "title", kind: "property", label: "Title", type: "text" }]).length,
    0
  );
});

void test("articles need a Body with content and can't have a File", () => {
  assert.deepEqual(
    problems(RESOURCE_FIELDS, doc(property("kind", "article"), property("description", ""))),
    ["body:missing"]
  );
  assert.deepEqual(problems(RESOURCE_FIELDS, doc(property("kind", "article"), body(" "))), [
    "body:empty"
  ]);
  assert.deepEqual(
    problems(
      RESOURCE_FIELDS,
      doc(property("kind", "article"), property("file", "ast_1"), body("Hi"))
    ),
    ["file:excluded"]
  );
  assert.deepEqual(problems(RESOURCE_FIELDS, doc(property("kind", "article"), body("Hi"))), []);
});

void test("files need an uploaded File and can't have a Body", () => {
  assert.deepEqual(problems(RESOURCE_FIELDS, doc(property("kind", "file"), property("file", ""))), [
    "file:empty"
  ]);
  assert.deepEqual(
    problems(RESOURCE_FIELDS, doc(property("kind", "file"), property("file", "ast_1"), body(""))),
    ["body:excluded"]
  );
});

void test("short links need a valid slug and only the chosen destination", () => {
  assert.deepEqual(
    problems(
      LINK_FIELDS,
      doc(
        property("slug", "Box Lid"),
        property("destination", "url"),
        property("url", "https://example.com/x")
      )
    ),
    ["slug:invalid"]
  );
  assert.deepEqual(
    problems(
      LINK_FIELDS,
      doc(
        property("slug", ""),
        property("destination", "file"),
        property("url", "https://www.google.com/")
      )
    ),
    ["slug:empty", "file:missing", "url:excluded"]
  );
  assert.deepEqual(
    problems(
      LINK_FIELDS,
      doc(
        property("slug", "box"),
        property("destination", "url"),
        property("url", "http://example.com")
      )
    ),
    ["url:invalid"]
  );
  assert.deepEqual(
    problems(
      LINK_FIELDS,
      doc(
        property("slug", "box"),
        property("destination", "resource"),
        property("resource", "entry:ent_abc123")
      )
    ),
    []
  );
  assert.deepEqual(
    problems(
      LINK_FIELDS,
      doc(
        property("slug", "box"),
        property("destination", "resource"),
        property("resource", "some text")
      )
    ),
    ["resource:invalid"]
  );
});

void test("slugify makes website slugs", () => {
  assert.equal(slugify("Box lid (v2)"), "box-lid-v2");
  assert.equal(slugify("  Café -- Guide "), "cafe-guide");
  assert.equal(slugify("!!!"), "");
});

const ARTICLE_FIELDS: RuleSchemaField[] = [
  ...RESOURCE_FIELDS,
  { id: "author", kind: "property", label: "Author", type: "text", options: [] },
  { id: "organisation", kind: "property", label: "Organisation", type: "text", options: [] },
  { id: "thumbnail", kind: "property", label: "Thumbnail", type: "image", options: [] }
];

void test("articles may have an Author, Organisation and Thumbnail; files can't", () => {
  const rules = getFieldRules(ARTICLE_FIELDS);
  const article = getFieldRuleOutcome(rules, new Map([["kind", "article"]]));
  const file = getFieldRuleOutcome(rules, new Map([["kind", "file"]]));

  assert.deepEqual([...article.required], ["body"]);
  assert.deepEqual([...article.excluded], ["file"]);
  assert.deepEqual([...file.required], ["file"]);
  assert.deepEqual([...file.excluded].sort(), ["author", "body", "organisation", "thumbnail"]);

  // Optional: an article without them, or with them empty, can be published.
  assert.deepEqual(problems(ARTICLE_FIELDS, doc(property("kind", "article"), body("Hi"))), []);
  assert.deepEqual(
    problems(
      ARTICLE_FIELDS,
      doc(
        property("kind", "article"),
        property("author", ""),
        property("thumbnail", ""),
        body("Hi")
      )
    ),
    []
  );
  assert.deepEqual(
    problems(
      ARTICLE_FIELDS,
      doc(property("kind", "file"), property("file", "ast_1"), property("author", "Sam"))
    ),
    ["author:excluded"]
  );
});

void test("a Resources schema without the optional article fields still follows Kind", () => {
  const rules = getFieldRules([
    ...RESOURCE_FIELDS,
    { id: "author", kind: "property", label: "Author", type: "text", options: [] }
  ]);
  const file = getFieldRuleOutcome(rules, new Map([["kind", "file"]]));

  assert.equal(rules.length, 1);
  assert.deepEqual([...file.excluded].sort(), ["author", "body"]);
});
