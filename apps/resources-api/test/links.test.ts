import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLinks, parseResource, type LinkOptions } from "../src/links.ts";
import { toImportLinks } from "../scripts/payload.ts";
import type { RawEntry } from "../src/source.ts";
import type { ContentItem } from "../src/types.ts";

const property = (name: string, value: unknown, type = "text") => ({ name, type, value });
const link = (
  id: string,
  values: { slug: string; destination: string; file?: string; resource?: string; url?: string },
  published = true
): RawEntry => ({
  id,
  name: `Label ${id}`,
  slug: `label-${id}`,
  published,
  updatedAt: "2026-11-05T00:00:00.000Z",
  properties: {
    slug: property("Slug", values.slug),
    destination: property("Destination", values.destination, "select"),
    file: property("File", values.file ?? "", "file"),
    resource: property("Resource", values.resource ?? ""),
    url: property("URL", values.url ?? "", "url"),
    note: property("Note", "Box lid, v2 kit")
  },
  fragments: {},
  assets: []
});
const item = (group: string, slug: string, status: "published" | "draft" = "published") =>
  ({ kind: "article", group, slug, status }) as ContentItem;
const content = [item("instructions", "assembly"), item("instructions", "wiring", "draft")];
const options = (owners: Record<string, string> = {}): LinkOptions => ({
  status: "published",
  resourcesPath: "/resources",
  owners,
  fileURL: async (entry, assetID) =>
    assetID === "ast_gone" ? null : `https://api.example/v1/assets/${entry.id}/${assetID}/source`
});

void test("each destination resolves; Note is never served", async () => {
  const built = await buildLinks(
    [
      link("ent_1", { slug: "assembly-guide", destination: "file", file: "ast_pdf1" }),
      link("ent_2", {
        slug: "assembly",
        destination: "resource",
        resource: "instructions/assembly"
      }),
      link("ent_3", {
        slug: "assembly-2",
        destination: "resource",
        resource: "https://robox.com.au/resources/instructions/assembly"
      }),
      link("ent_4", { slug: "shop", destination: "url", url: "https://shop.example/kit" }),
      link("ent_5", { slug: "hub", destination: "url", url: "/hub" })
    ],
    content,
    options()
  );

  assert.deepEqual(built.issues, []);
  assert.deepEqual(built.links, [
    {
      slug: "assembly-guide",
      to: "https://api.example/v1/assets/ent_1/ast_pdf1/source",
      updatedAt: "2026-11-05T00:00:00.000Z"
    },
    {
      slug: "assembly",
      to: "/resources/instructions/assembly",
      updatedAt: "2026-11-05T00:00:00.000Z"
    },
    {
      slug: "assembly-2",
      to: "/resources/instructions/assembly",
      updatedAt: "2026-11-05T00:00:00.000Z"
    },
    { slug: "shop", to: "https://shop.example/kit", updatedAt: "2026-11-05T00:00:00.000Z" },
    { slug: "hub", to: "/hub", updatedAt: "2026-11-05T00:00:00.000Z" }
  ]);
  assert.deepEqual(built.owners, {
    "assembly-guide": "ent_1",
    "assembly": "ent_2",
    "assembly-2": "ent_3",
    "shop": "ent_4",
    "hub": "ent_5"
  });
});

void test("broken links are left out and reported", async () => {
  const built = await buildLinks(
    [
      link("ent_1", { slug: "Bad Slug", destination: "url", url: "https://a.example" }),
      link("ent_2", { slug: "", destination: "url", url: "https://a.example" }),
      link("ent_3", {
        slug: "draft-target",
        destination: "resource",
        resource: "instructions/wiring"
      }),
      link("ent_4", { slug: "nowhere", destination: "resource", resource: "instructions/nope" }),
      link("ent_5", { slug: "gone", destination: "file", file: "ast_gone" }),
      link("ent_6", { slug: "no-file", destination: "file" }),
      link("ent_7", { slug: "js", destination: "url", url: "javascript:alert(1)" }),
      link("ent_8", { slug: "odd", destination: "page" })
    ],
    content,
    options()
  );

  assert.deepEqual(built.links, []);
  assert.deepEqual(built.owners, {});
  assert.deepEqual(
    built.issues.map((issue) => `${issue.severity} ${issue.target}`),
    [
      "error link/Bad Slug",
      "error link/label-ent_2",
      "error link/draft-target",
      "error link/nowhere",
      "error link/gone",
      "error link/no-file",
      "error link/js",
      "error link/odd"
    ]
  );
});

void test("a published slug can't move, keeps its owner, and is reported when it goes", async () => {
  const owners = { "assembly-guide": "ent_1", "box-lid": "ent_2", "retired": "ent_9" };
  const built = await buildLinks(
    [
      // A newer entry claiming a taken slug comes first in display order, but the owner keeps it.
      link("ent_3", { slug: "assembly-guide", destination: "url", url: "https://b.example" }),
      link("ent_1", { slug: "assembly-guide", destination: "url", url: "https://a.example" }),
      // Its slug was edited after publishing: still served under the original.
      link("ent_2", { slug: "box-lid-v2", destination: "url", url: "https://c.example" })
    ],
    content,
    options(owners)
  );

  assert.deepEqual(
    built.links.map(({ slug, to }) => [slug, to]),
    [
      ["assembly-guide", "https://a.example/"],
      ["box-lid", "https://c.example/"]
    ]
  );
  assert.deepEqual(
    built.issues.map((issue) => `${issue.severity} ${issue.target}`),
    ["error link/box-lid", "error link/assembly-guide", "warning link/retired"]
  );
  assert.deepEqual(built.owners, owners);
});

void test("a deleted link's slug can be taken over; drafts don't count as live", async () => {
  const built = await buildLinks(
    [
      link("ent_5", { slug: "retired", destination: "url", url: "https://d.example" }),
      link("ent_6", { slug: "later", destination: "url", url: "https://e.example" }, false)
    ],
    content,
    { ...options({ retired: "ent_9" }), status: "draft" }
  );

  assert.deepEqual(
    built.links.map(({ slug }) => slug),
    ["retired", "later"]
  );
  assert.deepEqual(built.issues, []);
  assert.deepEqual(built.owners, { retired: "ent_5" });
});

void test("resource destinations accept a group/slug, a site path or a site URL", () => {
  assert.deepEqual(parseResource("instructions/assembly", "/resources"), [
    "instructions",
    "assembly"
  ]);
  assert.deepEqual(parseResource("/resources/instructions/assembly/", "/resources"), [
    "instructions",
    "assembly"
  ]);
  assert.equal(parseResource("assembly", "/resources"), null);
});

void test("Payload redirects keep their slugs and absolute file URLs", () => {
  assert.deepEqual(
    toImportLinks(
      [
        { id: "1", slug: "assembly-guide", destination: { url: "/api/media/file/guide.pdf" } },
        { id: "2", slug: "gone", destination: null }
      ],
      "https://cms.example"
    ),
    [
      {
        sourceID: "1",
        slug: "assembly-guide",
        fileURL: "https://cms.example/api/media/file/guide.pdf"
      },
      { sourceID: "2", slug: "gone", fileURL: null }
    ]
  );
});
