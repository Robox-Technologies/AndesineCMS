import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRoboxMarkdown } from "@robox/resources-markdown";
import { buildResources } from "../src/resources.ts";
import { updateSlugState } from "../src/redirects.ts";
import type { RawEntry, RawResources, ResourceSource } from "../src/source.ts";

const property = (name: string, value: unknown, type = "text") => ({ name, type, value });
const settings = (slug: string, values: Record<string, string>, published = true): RawEntry => ({
  id: `ent_settings_${slug}`,
  name: slug,
  slug,
  published,
  updatedAt: "2026-11-01T00:00:00.000Z",
  properties: Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, property(key, value)])
  ),
  fragments: {},
  assets: []
});
const article = async (
  id: string,
  name: string,
  slug: string,
  markdown: string,
  description = "A short description."
): Promise<RawEntry> => ({
  id,
  name,
  slug,
  published: true,
  updatedAt: "2026-11-02T00:00:00.000Z",
  properties: {
    kind: property("Kind", "article", "select"),
    description: property("Description", description)
  },
  fragments: { body: { name: "Body", content: await fromRoboxMarkdown(markdown) } },
  assets: []
});
const source: ResourceSource = {
  load: async () => raw,
  asset: async (entry, assetID, variant) =>
    entry.assets.find((asset) => asset.assetID === assetID && asset.variant === variant) ?? {
      assetID,
      variant,
      format: "png",
      byteSize: 1,
      url: "https://draft.example/x"
    }
};
const lesson = {
  title: "Lesson Plans",
  tag: "Teach",
  blurb: "Classroom-ready lessons.",
  accent: "red"
};
let raw: RawResources;

void test("groups and content map to the spec's shapes, in tree order", async () => {
  raw = {
    version: "snp_1",
    groups: [
      {
        id: "coll_1",
        name: "Lesson Plans",
        slug: "lesson-plans",
        entries: [
          await article("ent_a", "First lesson", "first-lesson", "> [!TIP] Hi\n> There\n"),
          {
            id: "ent_f",
            name: "Slides",
            slug: "slides",
            published: true,
            updatedAt: "2026-11-03T00:00:00.000Z",
            properties: {
              kind: property("Kind", "file", "select"),
              description: property("Description", "The deck."),
              file: property("File", "https://files.example.com/decks/Lesson%201.pptx", "url")
            },
            fragments: {},
            assets: []
          }
        ]
      },
      { id: "coll_2", name: "Python Guides", slug: "python-guides", entries: [] }
    ],
    settings: [
      settings("lesson-plans", lesson),
      settings(
        "python-guides",
        { title: "Python Guides", tag: "Learn", blurb: "Hands-on.", accent: "green" },
        true
      ),
      settings("orphan", lesson)
    ],
    stray: [],
    links: []
  };

  const built = await buildResources(raw, {
    status: "published",
    publicURL: "https://api.example",
    source
  });

  assert.deepEqual(built.groups, [
    {
      slug: "lesson-plans",
      title: "Lesson Plans",
      tag: "Teach",
      blurb: "Classroom-ready lessons.",
      accent: "red",
      order: 1,
      status: "published"
    },
    {
      slug: "python-guides",
      title: "Python Guides",
      tag: "Learn",
      blurb: "Hands-on.",
      accent: "green",
      order: 2,
      status: "published"
    }
  ]);
  assert.equal(built.content.length, 2);
  assert.deepEqual(
    { ...built.content[0], body: undefined },
    {
      kind: "article",
      group: "lesson-plans",
      slug: "first-lesson",
      title: "First lesson",
      description: "A short description.",
      order: 1,
      status: "published",
      updatedAt: "2026-11-02T00:00:00.000Z",
      body: undefined
    }
  );
  assert.equal(built.content[0]!.body, "> [!TIP] Hi\n> There\n");
  assert.deepEqual(built.content[1]!.file, {
    url: "https://files.example.com/decks/Lesson%201.pptx",
    byteSize: null,
    type: "pptx",
    name: "Lesson 1.pptx"
  });
  assert.deepEqual(
    built.issues.map((issue) => issue.target),
    ["group/orphan"]
  );
});

void test("unpublished settings, reserved slugs and bad fields are excluded or reported", async () => {
  raw = {
    version: "snp_2",
    groups: [
      {
        id: "coll_1",
        name: "Lesson Plans",
        slug: "lesson-plans",
        entries: [await article("ent_a", "Long", "long", "Hi\n", "x".repeat(161))]
      },
      { id: "coll_3", name: "Python Reference", slug: "python-reference", entries: [] },
      { id: "coll_4", name: "Worksheets", slug: "worksheets", entries: [] }
    ],
    settings: [settings("lesson-plans", { ...lesson, accent: "purple", tag: "Teach the class" })],
    stray: [await article("ent_s", "Loose", "loose", "Hi\n")],
    links: []
  };

  const built = await buildResources(raw, {
    status: "published",
    publicURL: "https://api.example",
    source
  });

  assert.deepEqual(
    built.groups.map((group) => [group.slug, group.accent, group.order]),
    [["lesson-plans", "blue", 1]]
  );
  assert.deepEqual(
    built.issues.map((issue) => `${issue.severity} ${issue.target}`),
    [
      "warning group/lesson-plans",
      "error group/lesson-plans",
      "error content/lesson-plans/long",
      "error group/python-reference",
      "error group/worksheets",
      "warning content/loose"
    ]
  );
});

void test("draft reads keep groups without settings and use the source's asset URLs", async () => {
  raw = {
    version: "draft",
    groups: [
      {
        id: "coll_4",
        name: "Worksheets",
        slug: "worksheets",
        entries: [
          {
            ...(await article(
              "ent_i",
              "Pic",
              "pic",
              "![A robot](https://example.com/robot.png)\n"
            )),
            published: false
          }
        ]
      }
    ],
    settings: [],
    stray: [],
    links: []
  };
  raw.groups[0]!.entries[0]!.fragments.body!.content = await fromRoboxMarkdown(
    "![A robot](ast_123)\n",
    { imageAssetID: () => "ast_123" }
  );

  const built = await buildResources(raw, {
    status: "draft",
    publicURL: "https://api.example",
    source
  });

  assert.equal(built.groups[0]!.title, "Worksheets");
  assert.equal(built.groups[0]!.status, "draft");
  assert.equal(built.content[0]!.status, "draft");
  assert.equal(built.content[0]!.body, "![A robot](https://draft.example/x)\n");

  const published = await buildResources(raw, {
    status: "published",
    publicURL: "https://api.example/",
    source
  });

  assert.equal(published.content.length, 0);
});

void test("published images use stable adapter URLs", async () => {
  raw.settings = [settings("worksheets", lesson)];

  const built = await buildResources(raw, {
    status: "published",
    publicURL: "https://api.example/",
    source
  });

  assert.equal(
    built.content[0]!.body,
    "![A robot](https://api.example/v1/assets/ent_i/ast_123/display)\n"
  );
});

void test("slug renames become redirects; chains collapse and reused slugs drop", () => {
  const now = new Date("2026-11-07T00:00:00.000Z");
  let state = updateSlugState({ paths: {}, redirects: [] }, { ent_a: "/resources/g/a" }, now);

  state = updateSlugState(state, { ent_a: "/resources/g/b" }, now);
  state = updateSlugState(state, { ent_a: "/resources/g/c" }, now);

  assert.deepEqual(
    state.redirects.map(({ from, to }) => [from, to]),
    [
      ["/resources/g/a", "/resources/g/c"],
      ["/resources/g/b", "/resources/g/c"]
    ]
  );

  state = updateSlugState(state, { ent_a: "/resources/g/c", ent_b: "/resources/g/a" }, now);

  assert.deepEqual(
    state.redirects.map(({ from }) => from),
    ["/resources/g/b"]
  );
});

void test("an uploaded file resolves to a stable URL with its size, type and name", async () => {
  const fileEntry: RawEntry = {
    id: "ent_pdf",
    name: "Worksheet",
    slug: "worksheet",
    published: true,
    updatedAt: "2026-11-04T00:00:00.000Z",
    properties: {
      kind: property("Kind", "file", "select"),
      description: property("Description", "A printable worksheet."),
      file: property("File", "ast_pdf1", "file")
    },
    fragments: {},
    assets: [
      {
        assetID: "ast_pdf1",
        variant: "source",
        format: "pdf",
        byteSize: 52_000,
        filename: "Loops worksheet.pdf",
        url: "https://cms.example/content/assets/ws/snp/ent_pdf/ast_pdf1/source"
      }
    ]
  };
  const missing: RawEntry = {
    ...fileEntry,
    id: "ent_gone",
    slug: "gone",
    properties: { ...fileEntry.properties, file: property("File", "ast_gone", "file") },
    assets: []
  };

  raw = {
    version: "snp_files",
    groups: [
      { id: "coll_1", name: "Lesson Plans", slug: "lesson-plans", entries: [fileEntry, missing] }
    ],
    settings: [settings("lesson-plans", lesson)],
    stray: [],
    links: []
  };

  const built = await buildResources(raw, {
    status: "published",
    publicURL: "https://api.example",
    source: {
      load: async () => raw,
      asset: async (entry, assetID, variant) =>
        entry.assets.find((asset) => asset.assetID === assetID && asset.variant === variant) ?? null
    }
  });

  assert.deepEqual(
    built.content.map(({ slug }) => slug),
    ["worksheet"]
  );
  assert.deepEqual(built.content[0]!.file, {
    url: "https://api.example/v1/assets/ent_pdf/ast_pdf1/source",
    byteSize: 52_000,
    type: "pdf",
    name: "Loops worksheet.pdf"
  });
  assert.deepEqual(built.issues, [
    {
      severity: "error",
      target: "content/lesson-plans/gone",
      message: "File item's upload is not available."
    }
  ]);
});
