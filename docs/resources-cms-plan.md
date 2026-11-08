# Resources CMS: implementation plan

Spec: [Resources CMS: Agent Handoff](https://claude.ai/artifact/G5bEKcU3rxjd816vS36V8k) (rev 14, 2026-11-07).

**Approach:** Build the Resources CMS on this Andesine (Vrite v2) instance instead of a new stack. Most of the
spec maps onto built-in features: collections, inherited schemas, the `published` channel, webhooks and the
content-delivery API. New work falls into four parts:

1. **File uploads:** non-image file assets in core. Assets are image-only today.
2. **Resources API:** a small read adapter that turns Andesine content into the spec's group and content shapes
   and Ro/Box Markdown.
3. **Seed:** a re-runnable import script.

## Status (2026-11-08)

| #   | Work                                                                      | State                                                                                            |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Spike                                                                     | **Done**, findings below                                                                         |
| 2   | Workspace, collections, schemas, webhook                                  | **Scripted** in the seed; not yet run against a live instance                                    |
| 3   | Extension: `Callout`, "Add output below", "Wrap in callout", Groups panel | **Built** (`packages/robox/extension`); bundles and validates, not yet installed                 |
| 4   | Ro/Box Markdown converter                                                 | **Done** with tests (`packages/robox/markdown`)                                                  |
| 5   | Resources API adapter                                                     | **Done** with tests (`apps/resources-api`); bundles for Workers                                  |
| 6   | Seed: repo articles + round-trip check                                    | **Written** (`apps/resources-api/scripts/seed.ts`); needs an API key and the website repo to run |
| 7   | Core file assets                                                          | **Done**: PDF/PPTX/DOCX assets, `file` property, file links (migration 0055); Garage as S3       |
| 8   | Adapter: files, redirects, webhook                                        | **Done**; file items carry size, type and name from the asset                                    |
| 9   | Seed: old Payload items                                                   | **Written** (`--payload-url`, `scripts/payload.ts`); tested against a fake CMS, not the real one |
| 10  | Roles, `maxLength`                                                        | Roles **done** in the seed; `maxLength` skipped (reads validate content, see §4.4)               |

**Spike findings that changed the plan:**

- **Schemas are additive.** Inherited fields always apply to descendants (`packages/private/server/src/schema/inheritance/resolver.ts`).
  A config collection under `Resources` would inherit Kind, Description and File, so group settings live in a sibling
  root collection, `Resource Groups`, instead of `Resource Groups`.
- **Deleting a published entry does not unpublish it.** Deletes are soft and leave the entry in the published snapshot.
  Unpublish works on deleted entries (`includeDeleted: true`), so the adapter listens for `entry.deleted` and
  `collection.deleted` and unpublishes. That advances the channel, which triggers the rebuild.
- **Order:** the published tree is ordered by rank (`get-content-tree.ts`). `content.listEntries` and `entries.list`
  aren't in display order, so the adapter uses the tree, and draft reads sort by the entries' LexoRank `order`.
- **Publishing** enabled on `Resources` covers its child collections (`change-set.ts` checks publishing ancestors).
- **Body is a `Body` fragment.** A schema's content is its fields, so the article body is a fragment with every block
  type allowed. It is published as `fragments.body`.
- **Writes use MDX.** `entries.create` and `entries.update` take the whole entry as MDX: `# Title`, `<Property>` and
  `<Fragment name="Body">`. A `Callout` element survives MDX in both directions (checked).
- **Webhooks** follow Standard Webhooks v1 (`whsec_` secrets). The SDK's `verifyWebhookRequest` verifies them.

---

## 1. How the spec maps onto Andesine

| Spec concept                            | Andesine feature                                                                                  | Status                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------- |
| CMS instance                            | One workspace, "Ro/Box", holding a top-level `Resources` collection                               | built in                           |
| Group                                   | A child collection of `Resources` (`Resources/Lesson Plans`)                                      | built in                           |
| Group `slug`                            | The collection's derived slug (`toContentSlug("Lesson Plans")` = `lesson-plans`)                  | built in                           |
| Group `order`                           | The collection's rank, set by dragging in the sidebar                                             | built in                           |
| Group `title`, `tag`, `blurb`, `accent` | An entry in a `Resource Groups` config collection (see §2.2)                                      | new: schema + convention           |
| Group `status`                          | The publish state of that group's config entry                                                    | built in                           |
| Content item                            | An entry inside a group collection                                                                | built in                           |
| Content `title`                         | Entry name (the H1 in the editor)                                                                 | built in                           |
| Content `slug`                          | The entry's derived slug, unique among its siblings and checked on save (`CONTENT_NAME_CONFLICT`) | built in                           |
| Content `order`                         | Entry rank (LexoRank, set by dragging)                                                            | built in                           |
| Content `kind`, `description`, `file`   | Properties on a schema on `Resources`, inherited by every group                                   | new: schema                        |
| Content `body`                          | The entry's main content                                                                          | built in                           |
| Content `status`                        | Publish state in the `published` channel                                                          | built in                           |
| `updatedAt`                             | `version` on published content                                                                    | built in                           |
| Drafts excluded from reads              | The content API reads only channel snapshots                                                      | built in                           |
| Rebuild webhook                         | `publishing.channel_advanced` webhook scoped to `Resources`                                       | built in, needs config             |
| Read-only build token                   | API key with `read:publishing` only                                                               | built in                           |
| Tip, Warning and Try callouts           | `Callout` element (extension)                                                                     | **new**                            |
| Code block + title                      | `codeBlock` with `language` + `title`; already exports ` ```python title="demo.py" `              | built in                           |
| Output panel                            | `codeBlock` with `language: "output"`                                                             | built in (+ optional block action) |
| PDF, PPTX and DOCX files                | Assets accept `jpeg`, `png` and `webp` only                                                       | **new: core change**               |
| List groups, list content, get content  | Resources API adapter                                                                             | **new**                            |
| Slug rename redirects                   | Adapter records entry ID → slug history                                                           | **new**                            |

No website code changes here. The website is rewired to the Resources API later (out of scope).

---

## 2. Content model setup

### 2.1 Workspace and collections

```
~ (root)
├── Resources                 publishing enabled; holds the Resource schema (§2.3)
│   ├── Lesson Plans          → slug lesson-plans
│   ├── Instructions          → slug instructions
│   └── Python Guides         → slug python-guides
└── Resource Groups           publishing enabled; group settings schema (§2.2), one entry per group
```

- The order of group collections in the sidebar is the group `order`.
- `python-reference` is reserved. The adapter skips a collection with that slug and logs a warning. The extension
  (§3) shows a warning in its Groups panel.
- `Resource Groups` is a sibling of `Resources`, so it never shows up as a group and doesn't inherit the Resource schema.

### 2.2 Group metadata: `Resource Groups` config entries

Collections have only a name, rank and flags. They have no properties
(`packages/private/server/src/database/collections.ts`). The plan keeps group metadata in entries:

- Each group has one entry in `Resource Groups`. Its **name is the group's slug** (`lesson-plans`), so it joins to
  the content collection by slug. Duplicate names are already rejected.
- `Resource Groups` schema properties:

  | Property | Type                                     | Required | Notes                               |
  | -------- | ---------------------------------------- | -------- | ----------------------------------- |
  | Title    | text                                     | yes      | "Lesson Plans"                      |
  | Tag      | text                                     | yes      | 1–2 words; the adapter warns over 2 |
  | Blurb    | text                                     | yes      | One sentence                        |
  | Accent   | select: `red`, `yellow`, `green`, `blue` | yes      |                                     |

- Group `status` = whether this entry is published. A group with no published config entry is left out of
  published reads, even if its articles are published.
- Group `order` = the rank of the **content collection** (one place to reorder, next to the content itself).
- The extension's **"New resource group"** action (§3.3) creates the collection and the config entry together, so
  an editor never has to keep the two in sync by hand.

_Alternative (not recommended for v1):_ add native collection properties to core, which means schemas on the
collection record itself. This is cleaner for editors but touches the DB, contracts, sync and editor sidebar. Revisit
it if `Resource Groups` feels awkward in use.

### 2.3 Resource schema (on `Resources`, inherited by every group)

| Property    | Type                         | Required               | Notes                                                                             |
| ----------- | ---------------------------- | ---------------------- | --------------------------------------------------------------------------------- |
| Kind        | select: `article`, `file`    | yes, initial `article` |                                                                                   |
| Description | text                         | yes                    | ≤ 160 characters; checked by the adapter and, if added, schema `maxLength` (§4.4) |
| File        | file (new property type, §4) | only when Kind = file  |                                                                                   |

Body stays the main entry content. For `file` items it is ignored, or used as an optional note.

The body is a `Body` fragment (all block types). Until core file assets land (§4), **File is a `url` property**:
editors paste a link to a hosted file. The adapter also accepts `asset:<assetID>` values and objects with a `url`, so
moving to a real `file` property later doesn't change its response shape.

---

## 3. Ro/Box editor extension (`packages/robox/extension`)

Scaffold it with `npx andesine extensions init` and install it in the Ro/Box workspace.

### 3.1 `Callout` element view

- Element `Callout` in slash-menu category `"Ro/Box"`, with these props:
  - `type`: enum `tip` | `warning` | `try`, select control, default `tip`
  - `title`: string, input control, optional. An empty title uses the default title: "Tip", "Watch out" or "Try it".
- The view renders a tinted box with an icon per type and `<ContentSlot />` for the rich body.
- `accepts`: paragraphs, lists, inline code, links and code blocks. `rejects`: nested `Callout`.
- Three slash-menu presets (Tip, Warning, Try it) so editors never type `[!TIP]`.

### 3.2 Output block

- An output block is a `codeBlock` with `language: "output"`. It needs no new node type.
- A block action on code blocks, **"Add output below"**, inserts an empty `output` code block directly after the
  code block (`useEditor().insertAfter`).

### 3.3 Groups panel (left panel)

- Lists groups in order, each with its config status. It flags problems: a missing config entry, a reserved slug,
  a missing accent, or a description over 160 characters.
- A **New resource group** button asks for title, tag, blurb and accent. It then creates the
  `Resources/<Title>` collection and the `Resource Groups/<slug>` entry through the SDK.

### 3.4 Formatting rules the editor should enforce

- No raw HTML, font colours or sizes. Andesine has no colour or size marks, so only check that the schema's
  `allowedBlocks` doesn't add HTML elements.
- Tables: header row required. Cells already allow inline code and links. The Markdown exporter rejects multi-paragraph
  or merged cells (`converters/src/markdown/encode.ts`), and the adapter reports these as content errors.
- Images: require alt text. The adapter warns and the extension flags it in the panel.

---

## 4. Core change: file assets (PDF, PPTX, DOCX)

Assets are image-only end to end:

- `assetFileFormatType = ["jpeg", "png", "webp"]` in `contracts/src/assets/values.ts`
- download accepts only images (`apps/backend/src/lib/assets/download.ts`)
- the worker always runs `process-image.ts`
- extension host components offer only `ImageInput`

So file uploads need a core change either way.

### 4.1 Backend and contracts

- Add an asset **kind** (`image` | `file`) and file formats `pdf`, `pptx` and `docx`. Image formats stay as they are.
- Registering an upload accepts the new MIME types and checks magic bytes, not just the extension.
- The worker skips image processing for `file` assets and marks them `ready` with a single `original` variant.
- Size limit: a separate `MAX_FILE_UPLOAD_BYTES`, default 25 MB. This answers the spec's open question; confirm it.
- Delivery: `content.getAsset` serves `file` assets with `Content-Disposition: attachment; filename="<original>"` and
  the correct `Content-Type`.
- Published content's `assets[]` includes file assets with `byteSize` and `format`. The spec needs size and type.

### 4.2 `file` schema property type

- Add `"file"` to the property `type` enum (`contracts/src/schema/definition.ts`). Its value is an asset ID.
- Editor property view: upload, replace and remove, with file name and size shown. Reuse the image upload flow.
- Published content resolves the property to `{ url, byteSize, format, name }`.

### 4.3 Linking a file in an article body

- In the link menu, add "Link to uploaded file", which uploads or picks an entry asset and inserts a link to it.
- In the Markdown export, the adapter rewrites file-asset links to absolute URLs (§5.3).

### 4.4 Small schema addition (optional)

- `maxLength` on text properties, enforced on save, for Description ≤ 160. If skipped, the adapter and extension panel
  validate it instead.
- **Decision (2026-11-08): skipped.** Published reads re-validate content against its schema, so a too-long value
  would break reads instead of saves. `/v1/issues` and the Groups panel report long descriptions.

After the contract changes, run `pnpm typecheck --filter=@andesine/backend`, `pnpm openapi:export` and
`pnpm api:generate`.

---

## 5. Resources API adapter (`apps/resources-api`)

This is a Cloudflare Worker (Hono), deployed like `apps/edge`. It calls the Andesine content API with a
`read:publishing` key. It is the only thing the website talks to.

### 5.1 Endpoints

All endpoints are GET with a JSON response. Pass `?status=draft` to read the latest drafts. That needs a separate token
and is meant for previews.

| Spec action       | Endpoint                   | Source calls                                                                                                              |
| ----------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| List groups       | `/v1/groups`               | `content.getTree` on `/resources` + `content.listEntries` on `/resources/_groups` with `includeContent`                   |
| List content      | `/v1/content?group=<slug>` | `content.listEntries` with `collectionSlugPath` and `descendants` + `includeContent: true`, all pages on one `snapshotID` |
| Get content       | `/v1/content/:group/:slug` | `content.get` with `slugPath=/resources/<group>/<slug>`, or 404                                                           |
| (extra) Redirects | `/v1/redirects`            | Adapter's slug history (§5.4)                                                                                             |

The tree is ordered by rank (`get-content-tree.ts` orders by `rank`), but `listEntries` is ordered by ID. The adapter
therefore takes `order` (1, 2, 3…) from each item's position in the tree. One read uses one `snapshotID`, so all its
calls see the same snapshot.

### 5.2 Response shapes

```ts
type Group = {
  slug: string;
  title: string;
  tag: string;
  blurb: string;
  accent: "red" | "yellow" | "green" | "blue";
  order: number;
  status: "draft" | "published";
};
type ContentItem = {
  kind: "article" | "file";
  group: string;
  slug: string;
  title: string;
  description: string;
  order: number;
  status: "draft" | "published";
  updatedAt: string; // version timestamp
  body?: string; // article: Ro/Box Markdown
  file?: { url: string; byteSize: number; type: "pdf" | "pptx" | "docx" | string; name: string };
};
```

Export these types from a tiny `@robox/resources-types` file the website can copy or import.

### 5.3 Ro/Box Markdown exporter

Use `createMarkdownConverter()` from `@andesine/converters` with element handlers:

| Content                               | Markdown output                                                       |
| ------------------------------------- | --------------------------------------------------------------------- |
| `Callout {type, title}`               | `> [!TIP] Title` / `> [!WARNING]` / `> [!TRY]` then `> ` + body lines |
| `codeBlock` with `language` + `title` | ` ```python title="demo.py" ` (built-in `formatCodeMeta`)             |
| `codeBlock` with no `language`        | ` ```python ` (the spec's default language)                           |
| `codeBlock` with `language: "output"` | ` ```output `                                                         |
| `image`                               | `![alt](<stable absolute URL>)` (see below)                           |
| link to a file asset                  | `[text](<stable absolute file URL>)`                                  |
| link to `https://robox.com.au/...`    | rewritten to a site path (`/hub`)                                     |

The import direction uses the same handlers, so the seed can parse `> [!TIP]` back into `Callout` (§6).

**Stable asset URLs (important).** Published asset URLs contain a `snapshotID`, return
`Cache-Control: private, no-store`, and stop working when the snapshot's retention expires. A static site that
embeds them breaks later. The adapter instead serves `/v1/assets/:entryID/:assetID/:variant`. That route resolves the
current `published` snapshot, proxies the file, and caches it with `public, max-age=31536000, immutable`, keyed by asset ID.
Body URLs and `file.url` point there.

### 5.4 Redirects for renamed slugs

The `publishing.channel_advanced` webhook (§5.5) also hits the adapter. On each advance, the adapter compares
entry ID → slugPath against the last snapshot it saw, stored in Workers KV. Any change is recorded as
`old path → new path`. `/v1/redirects` returns the list for the website to emit as redirects.

### 5.5 Rebuild webhook

- Configure an Andesine webhook for `publishing.channel_advanced`, filtered to collection `Resources` and channel
  `published`.
- Deliver it to the adapter's `/v1/hooks/andesine`. The adapter verifies the signature, updates the redirect history,
  then POSTs to the website's build hook URL (env `SITE_BUILD_HOOK_URL`). The adapter sits in between because build
  hooks can't verify Andesine signatures, and the redirect history needs the event anyway.
- Deletes don't advance `published` on their own (see Status). The webhook also subscribes to `entry.deleted` and
  `collection.deleted`, and the adapter unpublishes the deleted item with `ANDESINE_PUBLISH_KEY`. That advances the
  channel, and the next event triggers the rebuild. Still to check on a live instance: one event per action.

### 5.6 Resilience

The website keeps its own pattern: any getter returns empty when the adapter is unreachable. On the adapter side,
`ETag` / `If-None-Match` from the content API is passed through, so repeat builds are cheap.

---

## 6. Seed and migration (`apps/resources-api/scripts/seed.ts`)

The seed is re-runnable and idempotent. It matches existing content by group slug + entry slug and updates instead of
duplicating. It talks to the Andesine API with a write-scoped key. Run it with:

```sh
pnpm --filter resources-api seed --site ../website --payload-url $OLD_CMS_URL
```

1. **Structure.** Ensure the workspace, `Resources`, `Resource Groups`, both schemas, and the 3 group collections
   (ranked Lesson Plans, Instructions, Python Guides) plus their `Resource Groups` entries with the spec's tag, blurb and
   accent. Publish the config entries.
2. **Articles.** Read the 13 files in `src/features/docs/articles/<group>/<slug>.md` from the website repo
   (branch `feature/python-docs`):
   - frontmatter `title` → entry name, `description` → Description, `order` → rank (sorted), body → content via the
     Ro/Box Markdown importer (§5.3), Kind = `article`.
   - Images in bodies are imported as assets (`import-url` / `import-content-images` already exist).
   - **Slug check:** if `toContentSlug(title) !== <file name>`, print the mismatch. Before launch, either rename the
     file slug, which is fine because `/resources` isn't public yet, or adjust the title.
   - **Round-trip test:** export each entry back through the adapter's exporter and diff it against the source
     body. Fail the run on any diff, except whitespace normalisation, which should be listed explicitly.
3. **Old Payload items.** Fetch the `content` collection from the old CMS (`cms.server.ts` shows the API shape):
   - `location = "Teacher Resources"` → Lesson Plans and `"Student Resources"` → Instructions.
   - Rich-text items become articles. Convert Payload's Lexical/Slate JSON → Markdown → importer, and flag anything
     unsupported. Download items become `file` entries, with the file re-uploaded as a file asset.
   - Leave Newsletter items and redirects untouched.
4. **Publish** everything imported from the repo. Leave old Payload imports as **drafts** for review.
5. Print a summary: created, updated and skipped counts, slug mismatches, and conversion warnings.

---

## 7. Roles

Open question in the spec: who can publish. Andesine already has roles and permissions (`services/roles`).
Recommendation: an **Editor** role that can edit and save but not publish, and a **Publisher** role that can publish.
Create both in the seed. Users still come from `pnpm user:create` (password-only auth).

---

## 8. Build order and estimates

| #   | Work                                                                                                      | Depends on        | Size  |
| --- | --------------------------------------------------------------------------------------------------------- | ----------------- | ----- |
| 1   | Spike: verify schema inheritance override, publish/unpublish/delete → `channel_advanced`, tree rank order | —                 | S     |
| 2   | Workspace, collections, schemas, API keys, webhook (scripted in the seed, step 1)                         | 1                 | S     |
| 3   | Extension: `Callout`, "Add output below", Groups panel                                                    | 2                 | M     |
| 4   | Ro/Box Markdown converter (export + import) with tests against the 13 sample articles                     | 3 (element shape) | M     |
| 5   | Resources API adapter: groups, content, get, stable assets, ETag passthrough                              | 4                 | M     |
| 6   | Seed script: repo articles + round-trip check                                                             | 4, 5              | S–M   |
| 7   | Core file assets + `file` property + file links                                                           | 1                 | **L** |
| 8   | Adapter: file items, redirects, webhook → build hook                                                      | 5, 7              | S     |
| 9   | Seed: old Payload items                                                                                   | 6, 7              | M     |
| 10  | Roles, `maxLength` (optional), docs for editors                                                           | 2                 | S     |

Steps 3–6 and step 7 can run in parallel. Articles can go live (steps 1–6) before file support lands.

---

## 9. Acceptance checklist (from the spec)

- [ ] Groups and content have the spec's fields, validation, and draft/published states (§2, §5.2)
- [ ] An article and a file can sit in the same group (Kind property, §2.3 + §4)
- [ ] An editor creates a new group ("Worksheets") with no code change (Groups panel, §3.3)
- [ ] Every formatting element can be produced without hand-typing syntax (§3.1, §3.2, §5.3)
- [ ] List groups, list content and get content work. Drafts never appear in published reads (§5)
- [ ] The seed creates 3 groups and 13 articles, and each Markdown body round-trips unchanged (§6)
- [ ] Publish, unpublish and delete each fire the rebuild webhook (§5.5, spike in step 1)

## 10. Open questions

1. **Hosting.** The plan assumes the existing deployment: backend + worker, with the web app and adapter on Cloudflare.
   Confirm where the Ro/Box workspace lives.
2. **File size limit.** 25 MB is proposed.
3. **Thumbnail and author on content.** Not planned. Adding them later is one schema property each.
4. **Who publishes.** Editor and Publisher roles are proposed (§7).
5. **Live preview against the real site.** The editor's built-in preview counts as the "Markdown preview" minimum. A real-site
   preview would need the website to read `?status=draft` from the adapter. Defer it.
