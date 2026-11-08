# Resources CMS

This Andesine instance holds the Ro/Box website's `/resources` content: every group (Lesson Plans, Instructions,
Python Guides and any added later) and the articles and files inside them. The exception is the generated Library
Reference. The website reads the content once per build through the **Resources API** and renders it with its
existing Markdown pipeline. Editors never touch the website repo.

The build plan and current status are in [resources-cms-plan.md](./resources-cms-plan.md). This document describes
how the system works.

## At a glance

```
 Editors                                  Andesine (this repo)
 ───────                                  ────────────────────
 Andesine web app ── edit, publish ──▶  Collections + schemas + `published` channel
   + built-in Callout/Output                 │                     │
   + Resource groups panel                   │ content API         │ webhook
                                             │ (read:publishing)   │ (channel advanced,
                                             ▼                     ▼  entry/collection deleted)
                                         Resources API  (apps/resources-api, Cloudflare Worker)
                                           · maps content to groups and content items
                                           · converts bodies to Ro/Box Markdown
                                           · serves stable image and file URLs
                                           · unpublishes deleted content
                                           · records slug renames, triggers the site build
                                             │                     │
                               GET /v1/...   │                     │ POST build hook
                                             ▼                     ▼
                                   Ro/Box website build  ◀──────────┘
                                   (renders /resources/<group>/<slug>)
```

| Part               | Location                                | What it does                                                                 |
| ------------------ | --------------------------------------- | ---------------------------------------------------------------------------- |
| Content model      | Andesine workspace (set up by the seed) | `Resources` and `Resource Groups` collections, their schemas, and publishing |
| Editor built-ins   | `packages/private/editor/src`           | Callout view and the Ro/Box slash items, in every workspace                  |
| Groups panel       | `apps/web/.../side-panel/groups`        | Resource groups panel in the web app's left menu                             |
| Markdown converter | `packages/robox/markdown`               | Converts Andesine content to and from Ro/Box Markdown                        |
| Resources API      | `apps/resources-api/src`                | The read API the website calls, and the webhook receiver                     |
| Seed               | `apps/resources-api/scripts/seed.ts`    | Sets up the workspace and imports the repo's articles                        |

---

## Content model

### Collections

```
~ (workspace root)
├── Resources                 publishing on; Resource schema
│   ├── Lesson Plans          → group slug lesson-plans
│   ├── Instructions          → group slug instructions
│   └── Python Guides         → group slug python-guides
└── Resource Groups           publishing on; group settings schema
    ├── lesson-plans          settings for Lesson Plans
    ├── instructions
    └── python-guides
```

- **A group** is a child collection of `Resources`. Its slug comes from its name (`Lesson Plans` → `lesson-plans`).
  Its order is its position in the sidebar.
- **A group's settings** (title, tag, blurb, accent) live in an entry in `Resource Groups` **named after the group's
  slug**. The two are joined by that name.
- **A content item** is an entry inside a group collection. Its slug comes from its name (the title). Its order is
  its position in the sidebar.
- Entries placed directly in `Resources`, outside any group, are ignored and reported as issues.

`Resource Groups` is a sibling of `Resources`, not a child, because Andesine schemas are additive. Every collection
inherits all its ancestors' fields, so a settings collection inside `Resources` would also get Kind, Description and
File.

### Resource schema (on `Resources`, inherited by every group)

| Field       | Kind                            | Key in the API | Notes                                                                       |
| ----------- | ------------------------------- | -------------- | --------------------------------------------------------------------------- |
| Kind        | select `article` / `file`       | `kind`         | Defaults to `article`                                                       |
| Description | text                            | `description`  | Required, ≤ 160 characters                                                  |
| File        | file (optional)                 | `file`         | For `file` items: an uploaded PDF, PPTX or DOCX (the value is its asset ID) |
| Body        | fragment, all blocks (optional) | `body`         | The article content                                                         |

The entry's name is the title.

### Group settings schema (on `Resource Groups`)

| Field  | Kind                                       | Key      | Notes                          |
| ------ | ------------------------------------------ | -------- | ------------------------------ |
| Title  | text                                       | `title`  | Card heading and sidebar label |
| Tag    | text                                       | `tag`    | 1–2 words                      |
| Blurb  | text                                       | `blurb`  | One sentence                   |
| Accent | select `red` / `yellow` / `green` / `blue` | `accent` | Defaults to `blue`             |

Andesine derives field keys from their labels in camelCase. If you rename a field, its key changes, and the
`FIELDS` map in `apps/resources-api/src/resources.ts` must change with it.

### Draft and published

The website reads only the `published` channel.

- A content item is live when its entry is published.
- A group is live when its **settings entry** is published. A group without a published settings entry is left out
  of published reads, along with everything in it, even published articles.
- Publishing is enabled on `Resources` and `Resource Groups`, which covers every collection under them.

### Slugs and renames

Slugs come from names, so renaming an entry or a group changes its URL. Andesine rejects two siblings with the
same slug when they're saved. The Resources API records every rename it sees and serves old → new redirects
(see [Redirects](#redirects)).

`python-reference` is reserved for the generated Library Reference. A group with that slug is skipped and reported.

---

## Editing

### Built into the editor

These are part of the editor itself, so every workspace has them with nothing to install.

| Feature                      | Where                         | What it does                                                                                                                                                                 |
| ---------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tip / Watch out / Try it** | Slash menu → Ro/Box           | Inserts a callout with its type already set, ready to type into.                                                                                                             |
| **Callout**                  | Slash menu → Ro/Box → Callout | A Tip callout. Hover its header to switch the type. Set an optional title in its block menu: the gutter handle, or right-click the header. An empty title shows the default. |
| **Output**                   | Slash menu → Ro/Box           | Inserts an `output` code block. Put it straight after a code block, and the website joins them as the "Output" panel.                                                        |

In the editor, a callout looks like it does on the site: a white card with a coloured bar on the left and a hard
shadow.

How it works:

- `packages/private/editor/src/ui/views/element-view/callout-view.ts` draws `<Callout>` elements.
- `packages/private/editor/src/lib/built-in-elements.ts` supplies the view, its props, its content rules (no nested
  callouts) and the slash items.

### Resource groups panel

| Feature             | Where     | What it does                                                                                                                                                                                                 |
| ------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Resource groups** | Left menu | Lists the groups in order and flags problems: a missing settings entry, a reserved slug, or an empty tag, blurb or accent. **New resource group** creates the collection and its settings entry in one step. |

A new group from the panel starts unpublished. Publish its settings entry to show it on the website.

### How content looks in the editor

The editor draws content the way the website renders it, so there's no separate preview. The styles are in
`packages/private/editor/src/robox-content.scss`, ported from the website's `docs.css`, the `.docs-prose` rules in
`DocsLayout.astro`, and the `global.css` colours. **Update them when the website's docs styles change.**

| Block        | In the editor                                                                                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text         | 18px body text, 30px / 22px headings, the site's colours and spacing, grey inline-code chips, blue links                                                                                                                      |
| Code block   | A framed card with a dark title bar: yellow dot, the block's title (or "Python"), an **Output** switch that adds or removes the output panel under it, and a working Copy button. Highlighted with the website's code colours |
| Output block | An "Output" panel. Placed straight after a code block, it joins that block, with a dashed divider, as on the site                                                                                                             |
| Table        | White card, dark header row, hard shadow                                                                                                                                                                                      |
| Callout      | White card, coloured bar (Tip yellow, Watch out red, Try it green), bold title, hard shadow                                                                                                                                   |

Keys for leaving a block:

- **Callout:** press Mod+Enter from anywhere inside it, press Enter on an empty last line, or press ↓ or → at the end when nothing follows.
- **Code or output block:** press ↓ or → at the end, or Mod+Enter.

The editor adds a paragraph to continue in when there isn't one. Slash-menu blocks also get a paragraph after
them when they'd be last.

### Formatting that reaches the website

| Want                      | Do this in the editor                             | Website receives                                                 |
| ------------------------- | ------------------------------------------------- | ---------------------------------------------------------------- |
| Section heading           | Heading 2                                         | `## Heading`                                                     |
| Sub-heading               | Heading 3                                         | `### Heading`                                                    |
| Bold, italic, inline code | Usual marks                                       | `**bold**`, `_italic_`, `` `code` ``                             |
| Lists                     | Bulleted or numbered list                         | `- item` / `1. item`                                             |
| Link                      | Link; site pages as paths (`/hub`)                | `[text](/hub)`. Full `robox.com.au` links are rewritten to paths |
| Table                     | Table with a header row, one paragraph per cell   | GitHub pipe table                                                |
| Code block                | Code block with a language and an optional title  | ` ```python title="demo.py" `                                    |
| Output panel              | `/output`, or a code block with language `output` | ` ```output `                                                    |
| Callout                   | `/tip`, `/watch out`, `/try it`, or `/callout`    | `> [!TIP] Title` + `> body` (also `[!WARNING]`, `[!TRY]`)        |
| Image                     | Upload an image and set alt text                  | `![alt](stable URL)`                                             |
| Link to a file            | Link menu → paperclip: upload a PDF, PPTX or DOCX | `[name](stable file URL)`                                        |
| Download item             | Kind `file`, then upload in the File property     | `file: { url, byteSize, type, name }`                            |

Tables with merged cells, or cells holding more than one paragraph, can't be written as Markdown. Such an article is
left out of reads and reported as an issue.

---

## Ro/Box Markdown converter

`@robox/resources-markdown` (`packages/robox/markdown/src/index.ts`) builds on `@andesine/converters/markdown`
and adds the website's dialect.

| Function                                                          | Use                                                                                                                   |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `toRoboxMarkdown(content, { imageURL?, resolveLink? })`           | Andesine content (an entry document, a fragment or a list of blocks) → Markdown. Leaves out the title and properties. |
| `fromRoboxMarkdown(markdown, { imageAssetID?, targetFragment? })` | Markdown body → an Andesine fragment document                                                                         |
| `normalizeRoboxMarkdown(markdown)`                                | Passes Markdown through the same parser and printer, so formatting-only differences disappear                         |
| `toSitePath(href)`                                                | `https://robox.com.au/hub` → `/hub`                                                                                   |

**Callouts.**

- On export, a `Callout` element becomes a blockquote whose first line is `[!TYPE] Title`. The marker line and the
  first paragraph share a paragraph, GitHub-style.
- On import, a blockquote whose first text starts with `[!TIP]`, `[!WARNING]` or `[!TRY]` becomes a
  `Callout {type, title?}`. Any other blockquote stays a quote.
- Titles must be plain text.

**Code.** Built-in handling keeps the language, the `title="…"` and exact indentation. `output` is an ordinary
language.

**Links to uploaded files.** An `asset:<assetID>` href is handed to `resolveLink`. The Resources API turns it into an
absolute download URL.

**Formatting differences.** The printer uses `-` bullets, `_` emphasis and padded tables. A source article written in
another style imports correctly, but its re-exported text differs in formatting only. The seed's round-trip check
compares normalised text for this reason.

---

## Resources API

A Cloudflare Worker (`apps/resources-api/src/index.ts`) that the website calls. All responses are JSON. Shapes
are in `src/types.ts`, which has no imports, so the website can copy it.

### Endpoints

| Method + path                                  | Returns                                                 |
| ---------------------------------------------- | ------------------------------------------------------- |
| `GET /v1/groups`                               | `Group[]`, in order                                     |
| `GET /v1/content`                              | `ContentItem[]` across all groups, grouped and in order |
| `GET /v1/content?group=<slug>`                 | `ContentItem[]` for one group                           |
| `GET /v1/content/<group>/<slug>`               | One `ContentItem`, or 404                               |
| `GET /v1/issues`                               | `Issue[]`: validation problems (see below)              |
| `GET /v1/redirects`                            | `Redirect[]`: old path → current path                   |
| `GET /v1/assets/<entryID>/<assetID>/<variant>` | Image or file bytes, cached for a year                  |
| `POST /v1/hooks/andesine`                      | Andesine webhook receiver                               |
| `GET /health`                                  | `{ ok: true }`                                          |

Add `?status=draft` to `groups`, `content` or `issues` to read the current working copy, including unpublished
content. Draft reads need `Authorization: Bearer <DRAFT_TOKEN>` and are never cached.

### Response shapes

```ts
interface Group {
  slug: string;
  title: string;
  tag: string;
  blurb: string;
  accent: "red" | "yellow" | "green" | "blue";
  order: number; // 1-based
  status: "draft" | "published";
}
interface ContentItem {
  kind: "article" | "file";
  group: string;
  slug: string;
  title: string;
  description: string;
  order: number; // 1-based within the group
  status: "draft" | "published";
  updatedAt: string; // ISO; the published version's time
  body?: string; // articles: Ro/Box Markdown
  file?: { url: string; byteSize: number | null; type: string; name: string };
}
```

### How a published read works

`src/source.ts` loads the content and `src/resources.ts` maps it.

1. `content.getTree` on `/resources` in the `published` channel gives the group collections and entries in display
   order, plus a `snapshotID`.
2. All `content.listEntries` calls are pinned to that snapshot: `/resources` with full content, and
   `/resource-groups` for the settings.
3. Each group collection is joined to its settings entry by slug, and each entry is mapped to a `ContentItem`. The
   `Body` fragment is converted with `toRoboxMarkdown`. Image URLs are rewritten to the stable `/v1/assets/...`
   form.
4. Problems are collected as `Issue`s rather than failing the read:

   | Severity | Problem                                                                                                                      | Effect                                              |
   | -------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
   | error    | Group has no published settings entry, or uses a reserved slug                                                               | Group and its content left out                      |
   | error    | Empty tag or blurb, or invalid accent                                                                                        | Group kept (an invalid accent falls back to `blue`) |
   | error    | Empty description, or more than 160 characters                                                                               | Item kept                                           |
   | error    | Article with no Body, a Body that can't be exported, or a file item with no file                                             | Item left out                                       |
   | warning  | Tag longer than 2 words, image without alt text or upload, settings entry with no matching collection, entry outside a group | Reported only                                       |

The result is cached in memory per snapshot. A build that calls `groups` and then `content` maps the content once.
Published responses carry an `ETag` tied to the snapshot and return `304` on `If-None-Match`.

**Draft reads** use the management API with a separate key (`ANDESINE_DRAFT_KEY`):

- `collections.list` gives the group collections, and `entries.list` plus `entries.get` give the entries, sorted by
  their LexoRank `order`.
- `status` on each record shows whether that entry is in the published snapshot.
- Image URLs are Andesine's short-lived signed URLs. They're fine for a preview but must not be stored.

### Stable asset URLs

Andesine's published asset URLs belong to one snapshot. They are marked `private, no-store` and stop working when
the snapshot's retention ends, so a static site can't embed them.

The Resources API publishes `/v1/assets/<entryID>/<assetID>/<variant>` instead. On a cache miss, the API:

1. reads the entry's current published content;
2. finds the asset's snapshot URL;
3. fetches the bytes;
4. returns them with `Cache-Control: public, max-age=31536000, immutable`, and stores them in the edge cache.

Asset IDs never change content. A replaced image is a new asset.

### Webhook flow

The seed (`--webhook-url`) registers one Andesine webhook. It's scoped to the `Resources` and `Resource Groups`
trees and the `published` channel, for three events:

| Event                                               | The Resources API…                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `publishing.channel_advanced` (channel `published`) | Reloads the content, updates the slug history, and POSTs `SITE_BUILD_HOOK_URL`                          |
| `entry.deleted`                                     | Unpublishes the entry with `ANDESINE_PUBLISH_KEY`, which advances the channel, so the row above follows |
| `collection.deleted`                                | Unpublishes the collection tree, with the same effect                                                   |

Andesine deletes are soft and **leave published content in the snapshot**, which is why deletes are unpublished
here. Requests are verified with the SDK's `verifyWebhookRequest` (Standard Webhooks v1 and the `whsec_` secret). Test
events get an immediate `200` and change nothing. Real events get a `202` and are processed in the background.

So publish, unpublish and delete each lead to exactly one rebuild trigger. Content goes live only on that rebuild.

### Redirects

On every advance of the `published` channel, the Resources API compares each entry's path,
`/resources/<group>/<slug>`, with the last path it saw. The history is kept in the `SLUGS` KV namespace
(`src/redirects.ts`):

- A change records `old → new`.
- Chains collapse: `a → b` followed by `b → c` gives `a → c` and `b → c`.
- A redirect is dropped once its old path is used by live content again.
- Paths of unpublished entries are kept, so republishing under a new slug still redirects.

The website should emit `/v1/redirects` as redirects at build time.

---

## Seed

`apps/resources-api/scripts/seed.ts` sets up the workspace and imports content. It's safe to re-run: content is
matched by name and updated only when its MDX differs.

```sh
ANDESINE_API_URL=http://localhost:43211 ANDESINE_ADMIN_KEY=adn_sk_... \
  pnpm --filter @robox/resources-api seed -- \
    --site ../website                 # website repo (branch feature/python-docs); omit to skip articles
    --site-url https://robox.com.au   # base for relative image paths (default)
    --webhook-url https://<resources-api>/v1/hooks/andesine   # optional: register the webhook
    --payload-url https://<old CMS>   # optional: import the old Teacher/Student Resources as drafts
    --no-publish                      # import without publishing
    --dry-run                         # print what would change
```

The admin key needs `collections`, `entries`, `publishing`, `webhooks`, `roles` and the read permissions.

What it does, in order:

1. **Structure.** It creates `Resources` and `Resource Groups` if they're missing, enables publishing on both, and
   applies both schemas. Field IDs are kept by label, so re-runs don't migrate content. The field definitions are in
   `scripts/seed-config.ts`.
2. **Groups.** It ensures the three group collections in order, then creates and publishes their settings entries.
3. **Articles.** For each `src/features/docs/articles/<group>/<slug>.md` file:
   - frontmatter `title` becomes the entry name, `description` becomes Description, and Kind is set to `article`;
   - the body is parsed with `fromRoboxMarkdown`, and relative image URLs are resolved against `--site-url` so the
     server can import them;
   - the entry is written as whole-entry MDX (`# Title`, `<Property … />`, `<Fragment name="Body">…</Fragment>`; see
     `scripts/seed-content.ts`);
   - entries are reordered by frontmatter `order` and published.
4. **Checks.**
   - It warns when `toContentSlug(title)` doesn't match the file name, because the URL would change. Fix the title or
     the file before launch.
   - It warns about missing or long descriptions.
   - It reads each imported Body back, exports it, and compares it with the normalised source, comparing images by alt
     text. Any difference fails the run with a non-zero exit code.
5. **Webhook.** With `--webhook-url`, it creates the webhook unless one with that URL already exists. It prints the
   `whsec_` secret **once**. Store it as `ANDESINE_WEBHOOK_SECRET`.

It also:

- **Roles.** Sets the `Editor` role to edit and save without publishing, and creates `Publisher`, which can also
  publish (the key needs `roles`). Add people with `pnpm user:create … --role Editor` or `--role Publisher`.
- **Titles with `/`.** Entry names can't contain `/`, so "Ro/Box" is written with a division slash (`∕`), which
  looks the same. The slug is `ro-box` either way.
- **Old Payload items** (`--payload-url <old CMS origin>`). Imports published "Teacher Resources" items into Lesson
  Plans and "Student Resources" into Instructions, as **drafts** for review. Articles are converted from Lexical
  to Ro/Box Markdown (`scripts/payload.ts`); anything unsupported is kept as text and reported. Downloads are
  re-uploaded as file assets, once per entry. An item whose title matches a repo article is skipped. Without
  `--site`, existing entries are never changed.

---

## Configuration and deployment

### Resources API (`apps/resources-api/wrangler.jsonc`)

| Name                            | Kind             | Purpose                                                              |
| ------------------------------- | ---------------- | -------------------------------------------------------------------- |
| `ANDESINE_API_URL`              | var              | Andesine API origin                                                  |
| `PUBLIC_URL`                    | var              | This Worker's public origin; absolute asset URLs are built from it   |
| `RESOURCES_PATH`, `GROUPS_PATH` | var              | Slug paths of the two collections (`/resources`, `/resource-groups`) |
| `SLUGS`                         | KV binding       | Slug history for redirects (`wrangler kv namespace create SLUGS`)    |
| `ANDESINE_READ_KEY`             | secret           | `read:publishing` key for published reads                            |
| `ANDESINE_DRAFT_KEY`            | secret, optional | `read:entries` + `read:collections` key for `?status=draft`          |
| `ANDESINE_PUBLISH_KEY`          | secret, optional | `publishing` key used to unpublish deleted content                   |
| `ANDESINE_WEBHOOK_SECRET`       | secret           | The webhook's `whsec_` secret                                        |
| `DRAFT_TOKEN`                   | secret, optional | Bearer token that unlocks draft reads                                |
| `SITE_BUILD_HOOK_URL`           | secret           | The website host's deploy hook                                       |

Set the secrets with `wrangler secret put <NAME>`. For local runs, copy `.dev.vars.example` to `.dev.vars`.

```sh
pnpm --filter @robox/resources-api dev      # http://localhost:43220
pnpm --filter @robox/resources-api deploy
```

### Website side (later, out of scope here)

The full handoff is in [robox-website-handoff.md](./robox-website-handoff.md). In short, at build time the website:

- fetches `/v1/groups` and `/v1/content`, keeping the "empty on failure" pattern;
- merges the Library Reference in after the CMS groups;
- emits `/v1/redirects`;
- deletes `src/features/docs/articles/` after the switch.

---

## Development

```sh
pnpm --filter @robox/resources-markdown test   # converter: callouts, code/output, links, round trip
pnpm --filter @robox/resources-api test        # mapping, validation, draft vs published, redirects, rendering
pnpm --filter @robox/resources-api typecheck
```

`packages/robox/markdown/test/fixtures/all-elements.md` uses every element in the website's formatting table. Add
cases there when the dialect grows.

To change the dialect, edit `packages/robox/markdown/src/index.ts`. The Resources API and the seed both use it, so
export and import stay in step. To add a schema field, add it in `scripts/seed-config.ts`, re-run the seed, and read
it in `src/resources.ts` through its camelCase key.

## Known limitations

- **File types.** Uploads are PDF, PPTX or DOCX, up to `ASSET_MAX_FILE_UPLOAD_BYTES` (25 MB). The worker checks
  the bytes match the extension. Older `File` values holding a URL still work.
- **The editor's styles are a port** of the website's (see How content looks in the editor), so style changes on
  the website need copying across.
- **Callout titles are plain text.** Formatting in a title line is not kept.
- **Draft image URLs expire.** Don't store draft reads.
- **Group order** in draft reads follows `collections.list`, which returns collections in their parent's order.
  Published reads use the published tree, which is ordered by rank.
- **Not yet deployed.** The end-to-end flow (seed, edit and publish in the app, webhook, Resources API read, build
  hook) runs locally against a fresh database; it has not run against a hosted instance.
