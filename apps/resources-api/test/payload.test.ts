import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRoboxMarkdown, toRoboxMarkdown } from "@robox/resources-markdown";
import { lexicalToMarkdown } from "../scripts/payload.ts";

const CMS = "https://cms.example";
const text = (value: string, format = 0) => ({ type: "text", text: value, format });
const paragraph = (...children: object[]) => ({ type: "paragraph", children });
const doc = (...children: object[]) => ({ root: { type: "root", children } });

void test("Lexical blocks and marks become Ro/Box Markdown", () => {
  const { markdown, warnings } = lexicalToMarkdown(
    doc(
      { type: "heading", tag: "h1", children: [text("Getting started")] },
      paragraph(
        text("Plug in the "),
        text("USB cable", 1),
        text(" and run "),
        text("robot.go()", 16),
        text(". "),
        text(" Really ", 2)
      ),
      {
        type: "list",
        listType: "number",
        children: [
          { type: "listitem", children: [text("Open the app")] },
          {
            type: "listitem",
            children: [
              text("Connect"),
              {
                type: "list",
                listType: "bullet",
                children: [{ type: "listitem", children: [text("over Bluetooth")] }]
              }
            ]
          }
        ]
      },
      paragraph(
        text("See "),
        { type: "link", fields: { url: "https://robox.com.au/hub" }, children: [text("the hub")] },
        { type: "linebreak" },
        text("Next line")
      ),
      { type: "quote", children: [text("Be careful")] },
      {
        type: "code",
        language: "python",
        children: [text("print(1)"), { type: "linebreak" }, text("print(2)")]
      },
      { type: "horizontalrule" },
      { type: "upload", value: { url: "/media/robot.png", alt: "A robot", mimeType: "image/png" } },
      paragraph(text("1. not a list *really*"))
    ),
    CMS
  );

  assert.equal(
    markdown,
    [
      "## Getting started",
      "Plug in the **USB cable** and run `robot.go()`.  _Really_ ",
      "1. Open the app\n2. Connect\n   - over Bluetooth",
      "See [the hub](https://robox.com.au/hub)\\\nNext line",
      "> Be careful",
      "```python\nprint(1)\nprint(2)\n```",
      "---",
      "![A robot](https://cms.example/media/robot.png)",
      "1\\. not a list \\*really\\*"
    ].join("\n\n") + "\n"
  );
  assert.deepEqual(warnings, []);
});

void test("unsupported content is kept as text and reported", () => {
  const { markdown, warnings } = lexicalToMarkdown(
    doc(
      paragraph(text("under", 8)),
      {
        type: "upload",
        value: { url: "/media/plan.pdf", filename: "plan.pdf", mimeType: "application/pdf" }
      },
      { type: "upload", value: "64f0deleted" },
      { type: "relationship", children: [text("kept")] }
    ),
    CMS
  );

  assert.equal(markdown, "under\n\n[plan.pdf](https://cms.example/media/plan.pdf)\n\nkept\n");
  assert.deepEqual(warnings, [
    "Underline, subscript and superscript were dropped",
    '"plan.pdf" is linked, not uploaded; upload it to the entry',
    "An upload whose file is gone was dropped",
    'Unsupported block "relationship" kept as text'
  ]);
});

void test("converted Markdown imports into the editor's content and exports back", async () => {
  const { markdown } = lexicalToMarkdown(
    doc(
      { type: "heading", tag: "h2", children: [text("Steps")] },
      {
        type: "list",
        listType: "bullet",
        children: [{ type: "listitem", children: [text("one", 1)] }]
      },
      paragraph(text("a_b * c"))
    ),
    CMS
  );
  const body = await fromRoboxMarkdown(markdown);

  assert.equal(await toRoboxMarkdown(body), "## Steps\n\n- **one**\n\na\\_b \\* c\n");
});
