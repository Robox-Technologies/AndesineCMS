import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  fromRoboxMarkdown,
  normalizeRoboxMarkdown,
  toRoboxMarkdown,
  toSitePath,
  type ContentNode
} from "../src/index.ts";

const fixture = await readFile(new URL("./fixtures/all-elements.md", import.meta.url), "utf8");
const find = (node: ContentNode, predicate: (node: ContentNode) => boolean): ContentNode[] => [
  ...(predicate(node) ? [node] : []),
  ...(node.content ?? []).flatMap((child) => find(child, predicate))
];
const roundTrip = async (markdown: string) => {
  const document = await fromRoboxMarkdown(markdown, { imageAssetID: (image) => image.url });

  return toRoboxMarkdown(document, { imageURL: (node) => String(node.attrs?.assetID) });
};

void test("callouts import as Callout elements with type and optional title", async () => {
  const document = await fromRoboxMarkdown(fixture);
  const callouts = find(document, (node) => node.type === "element");

  assert.deepEqual(
    callouts.map((node) => node.attrs?.props),
    [
      { type: "tip", title: "Charge first" },
      { type: "warning" },
      { type: "try", title: "Make it spin" }
    ]
  );
  assert.equal(find(document, (node) => node.type === "blockquote").length, 1);
  // The try callout keeps its paragraph and list.
  assert.deepEqual(
    callouts[2]!.content!.map((node) => node.type),
    ["paragraph", "bulletList"]
  );
});

void test("code blocks keep language, title and indentation; output is a code block", async () => {
  const document = await fromRoboxMarkdown(fixture);
  const blocks = find(document, (node) => node.type === "codeBlock");

  assert.deepEqual(
    blocks.map((node) => [node.attrs?.language, node.attrs?.title]),
    [
      ["python", "demo.py"],
      ["output", null],
      ["python", null]
    ]
  );
  assert.match(blocks[0]!.content![0]!.text!, /\n {4}robot\.forward\(10\)/);
});

void test("callouts export in the website's exact syntax", async () => {
  const markdown = await roundTrip(fixture);

  assert.match(markdown, /^> \[!TIP\] Charge first\n> Make sure the battery is full\.$/m);
  assert.match(markdown, /^> \[!WARNING\]\n> Keep fingers clear of the wheels\.$/m);
  assert.match(
    markdown,
    /^> \[!TRY\] Make it spin\n> Change `forward` to `turn`\.\n>\n> - Try 90 degrees$/m
  );
  assert.match(markdown, /^```python title="demo\.py"$/m);
  assert.match(markdown, /^```output$/m);
});

void test("the fixture round-trips unchanged after normalisation", async () => {
  const normalized = await normalizeRoboxMarkdown(fixture);

  assert.equal(await roundTrip(normalized), normalized);
  // Normalisation only changes table padding here; every line of content survives.
  for (const line of [
    "## Before you start",
    "> [!TIP] Charge first",
    '```python title="demo.py"'
  ]) {
    assert.ok(normalized.includes(line), line);
  }
});

void test("export rewrites robox.com.au links to site paths and applies resolveLink", async () => {
  const document = await fromRoboxMarkdown(
    "See [the hub](https://robox.com.au/hub) and [the file](asset:ast_1).\n"
  );
  const markdown = await toRoboxMarkdown(document, {
    resolveLink: (href) =>
      href.startsWith("asset:") ? `https://cdn.example.com/${href.slice(6)}` : href
  });

  assert.equal(markdown, "See [the hub](/hub) and [the file](https://cdn.example.com/ast_1).\n");
  assert.equal(toSitePath("https://www.robox.com.au"), "/");
  assert.equal(toSitePath("https://example.com/robox.com.au"), "https://example.com/robox.com.au");
});

void test("a callout written in the editor with an empty body still exports", async () => {
  const markdown = await toRoboxMarkdown([
    {
      type: "element",
      attrs: { name: "Callout", props: { type: "warning", title: "Hot" }, selfClosing: false },
      content: [{ type: "paragraph" }]
    }
  ]);

  assert.equal(markdown, "> [!WARNING] Hot\n");
});
