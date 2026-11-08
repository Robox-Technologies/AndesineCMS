# Handoff: wiring the Ro/Box website to the Resources CMS

**For:** whoever changes `~/Desktop/NewRoboxWebsite` (branch `feature/python-docs`) to read `/resources` from the
CMS. **Status (2026-11-08):** the CMS side is done and runs locally (see [resources-cms.md](./resources-cms.md)). The
website side hasn't started; it still reads Markdown files from `src/features/docs/articles/`.

## The model in one paragraph

The website is a **static Astro build**. It doesn't call the CMS from the browser and doesn't render content on
request. At build time it fetches every published group and content item from the **Resources API**
(`apps/resources-api`). It feeds the Markdown bodies through the **same remark pipeline it already uses** and writes
static pages. When an editor publishes, unpublishes or deletes something, the Resources API POSTs the site's
**build hook**, and the new build picks up the change. Nothing goes live between builds.

```
 editor publishes ─▶ Andesine ─webhook─▶ Resources API ─POST build hook─▶ website host runs `npm run build`
                                              ▲                                    │
                                              └──── GET /v1/groups, /v1/content ───┘   (+ /v1/redirects)
                                                     images/files: <img src> / <a href> straight to /v1/assets/…
```

## What the website gets

Base URL: the deployed Worker, for example `https://resources-api.robox.com.au`. Locally it's
`http://localhost:43220` (`pnpm --filter @robox/resources-api dev`).

| Call                           | Use at build time                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/groups`               | `Group[]` in display order: slug, title, tag, blurb, accent, order. Replaces the hard-coded `CATEGORIES` in `src/features/docs/nav.ts` |
| `GET /v1/content`              | `ContentItem[]` for every group, in order. One call is enough for a whole build                                                    |
| `GET /v1/redirects`            | `{ from, to, at }[]`, old path → current path, for renamed slugs                                                                  |
| `GET /v1/issues`               | Validation problems. Log them in the build output; don't fail on them                                                              |
| `GET /v1/assets/<…>`           | Never called by the build. Image `src` and file `href` URLs in the content point here, and browsers load them directly          |

The types are in `apps/resources-api/src/types.ts`. **Copy that file as-is** into the website, for example to
`src/features/docs/cms-types.ts`. It has no imports. In short:

```ts
Group       { slug, title, tag, blurb, accent: 'red'|'yellow'|'green'|'blue', order, status }
ContentItem { kind: 'article'|'file', group, slug, title, description, order, status, updatedAt,
              body?: string  /* articles: Ro/Box Markdown */,
              file?: { url, byteSize, type, name }  /* file items */ }
```

Guarantees the website can rely on:

- Published reads only contain groups whose settings entry is published, and items that passed validation. Broken
  items are left out and show up in `/v1/issues`, not as half-rendered pages.
- `body` is the dialect the site already renders: ` ```python title="x.py" `, ` ```output ` right after a code
  block, `> [!TIP] Title` / `[!WARNING]` / `[!TRY]`, GitHub pipe tables, and `-` / `1.` lists. Full
  `robox.com.au` links arrive as site paths (`/hub`).
- Image and file URLs are absolute, stable and cacheable forever (`immutable`), so baking them into static HTML is
  safe. A replaced image gets a new URL.
- `python-reference` is reserved. The CMS never returns a group with that slug, so the hand-built Library Reference
  can't clash.
- Published responses send an `ETag` and answer `If-None-Match` with `304`. Optional, but cheap to use.

## Changes in the website repo

### 1. Config

Add `RESOURCES_API_URL` to the website's env, read with `process.env` at build time like `CMS_URL` in
`src/utils/server/cms.server.ts`. It's server-only. Never expose it to client code. No key is needed for published
reads.

### 2. Replace the glob loader with an API loader (`src/content.config.ts`)

Keep the `resources` collection and keep entry IDs as `<group>/<slug>`. Then `nav.ts`, `[category]/[slug].astro`
and `DocsLayout.astro` keep working with small changes.

```ts
import { defineCollection } from 'astro:content'
import { z } from 'astro/zod'
import type { ContentItem, Group } from '@/features/docs/cms-types'

const API = process.env.RESOURCES_API_URL

async function get<T>(path: string): Promise<T> {
    const response = await fetch(`${API}${path}`)
    if (!response.ok) throw new Error(`[resources] ${path} responded ${response.status}`)
    return response.json() as Promise<T>
}

const resources = defineCollection({
    loader: {
        name: 'robox-resources',
        load: async ({ store, renderMarkdown, logger }) => {
            const items = await get<ContentItem[]>('/v1/content')
            const issues = await get<{ severity: string; target: string; message: string }[]>('/v1/issues')
            for (const issue of issues) logger.warn(`${issue.severity} ${issue.target}: ${issue.message}`)

            store.clear()
            for (const item of items) {
                const id = `${item.group}/${item.slug}`
                store.set({
                    id,
                    data: { ...item },
                    digest: item.updatedAt,
                    // See step 3: this path is what switches on the docs remark plugins.
                    rendered: item.body
                        ? await renderMarkdown(item.body, {
                              fileURL: new URL(`./src/features/docs/articles/${id}.md`, `file://${process.cwd()}/`),
                          })
                        : undefined,
                })
            }
        },
    },
    schema: z.object({
        kind: z.enum(['article', 'file']),
        group: z.string(),
        slug: z.string(),
        title: z.string(),
        description: z.string(),
        order: z.number(),
        updatedAt: z.string(),
        body: z.string().optional(),
        file: z.object({ url: z.string(), byteSize: z.number().nullable(), type: z.string(), name: z.string() }).optional(),
    }),
})

export const collections = { resources }
```

Groups aren't a collection. Fetch `/v1/groups` in `nav.ts` (step 4), or add a second small collection. Either works.

### 3. Keep the docs Markdown treatment working (important)

`astro/integrations/markdown/roboxDocs.ts` only transforms files whose **path** contains
`src/features/docs/articles/`. `isDocsGuide()` checks this, and `roboxSectionize.ts` uses it the other way round.
API content has no file, so without care it would get the site's two-column article sectioning and no code
frames or callouts.

The loader above passes a virtual `fileURL` under that folder to Astro's `renderMarkdown(content, { fileURL })`, so
the existing check matches with no plugin changes. The folder doesn't need to exist. If you'd rather not depend on
a fake path, change `isDocsGuide` to also accept a flag, and pass that flag in from the loader. Either way, check one
page with a titled code block, an output panel and a callout before switching over.

### 4. Build the nav from the API (`src/features/docs/nav.ts`)

- Replace `CATEGORIES` with `/v1/groups` mapped to `CategoryInfo` (`slug` → `id`), then **append the Library
  Reference** category and its `HAND_LISTED` pages, which stay in the repo.
- Sort pages by `order` within each group. The API already returns them in order. Use `blurb: data.description`
  as today.
- `findPage`, prev/next and `href()` stay as they are, because IDs are still `<group>/<slug>`.
- Fetch groups once per build. Memoise the promise in the module, because `getDocsSections()` is called by every
  page.

### 5. File items (new)

An item with `kind: 'file'` has no `body`. It has `file: { url, byteSize, type, name }`, for example a lesson-plan
PDF or PPTX.

**Recommendation:** still give each one a page at `/resources/<group>/<slug>`, so URLs, the sidebar, prev/next and
search work the same as for articles. In `[category]/[slug].astro`, render a download card instead of `<Content />`:
the description, the file type and size, and a "Download" button whose `href` is `file.url`. The browser fetches the
file straight from the Resources API. `byteSize` can be `null`, so hide the size when it is.

### 6. Redirects

Slugs come from titles, so renaming an article changes its URL. Load `/v1/redirects` in `astro.config.ts` (it's an
ES module, so top-level `await` works) and merge them into `redirects`:

```ts
const cmsRedirects = await fetch(`${process.env.RESOURCES_API_URL}/v1/redirects`)
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])
// redirects: { '/teacher': '/resources', '/docs/python': '/resources',
//              ...Object.fromEntries(cmsRedirects.map((r) => [r.from, r.to])) }
```

The API never returns a redirect whose `from` is a live page, and chains arrive collapsed.

### 7. When the API is unreachable

`cms.server.ts` returns empty when Payload is down. **Don't copy that for resources in production.** A successful
build with zero resources would deploy a site with every `/resources/...` page gone. Recommended:

- If `RESOURCES_API_URL` is unset (local dev without the CMS), log a warning and load nothing, as today.
- If it is set and a request fails, **throw**, so the build fails and the last good deploy stays live.

The redirects fetch above can stay lenient. Missing redirects aren't destructive.

### 8. The build hook

The Resources API sends a bare `POST` with no body and no headers to `SITE_BUILD_HOOK_URL` after every publish
change. Whatever hosts the site (currently an Astro Node `standalone` build on `robox.com.au` /
`dev.robox.com.au`) needs a URL that, when POSTed, runs `npm run build` and deploys. Then set it on the Worker
with `wrangler secret put SITE_BUILD_HOOK_URL`.

- Hosts with deploy hooks (Cloudflare Pages, Netlify, Vercel) give you a secret URL. Use it directly.
- **GitHub Actions `repository_dispatch` won't work as-is.** It needs an `Authorization` header and a JSON body.
  Either add a small relay, or extend `handleHook` in `apps/resources-api/src/index.ts` to send them.
- Several publishes in a row trigger several builds. That's harmless, but if builds queue up, debounce on the
  host's side.

### 9. Clean up after the switch

- Run the seed against production once (see resources-cms.md → Seed). It imports the repo's articles, so check its
  slug warnings first. A title that doesn't slugify to the current file name would change that URL.
- Delete `src/features/docs/articles/` and the `glob` import.
- `/articles/[slug]` and `ResourceCard` still read the old Payload CMS (Teacher/Student Resources). The seed's
  `--payload-url` imports those items as drafts. Decide whether to retire those Payload reads once the drafts are
  reviewed and published. That's not decided yet.
- The iOS build (`IOS_BUILD=true`) strips everything except `/hub` and `_astro`, so it isn't affected. It still
  fetches during the build, though, so give it `RESOURCES_API_URL` or leave the variable unset there.

## Things to keep in step

| If this changes…                                                | …also change                                                                                       |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| The site's docs styles (`docs.css`, `DocsLayout.astro` prose, `global.css` colours) | `packages/private/editor/src/robox-content.scss` in the CMS, so the editor still looks like the site |
| The Markdown dialect (new callout type, new code-fence meta)     | `packages/robox/markdown` in the CMS, and its fixture `test/fixtures/all-elements.md`               |
| `apps/resources-api/src/types.ts`                               | The copy in the website                                                                            |
| A new accent colour                                             | The `accent` select in `scripts/seed-config.ts`, `types.ts`, and the website's `accentBg` maps     |

## Optional: preview builds

`?status=draft` with `Authorization: Bearer <DRAFT_TOKEN>` returns unpublished content too. A separate, `noindex`
preview deploy could build from it. Draft image URLs **expire**, so preview builds must never be the production
deploy, and their output must not be cached long-term. The editor already renders content like the site, so this
is optional.

## Done when

- [ ] `npm run build` with `RESOURCES_API_URL` set produces every `/resources/<group>/<slug>` page from the API,
      and the HTML matches today's for the seeded articles: code frames, output panels, callouts, tables.
- [ ] Group cards on `/resources` come from `/v1/groups`, in CMS order, with Library Reference last.
- [ ] A file item renders a working download page.
- [ ] Renaming an article in the CMS and publishing triggers a build. The old URL redirects to the new one.
- [ ] Unpublishing or deleting an article in the CMS removes its page on the next build.
- [ ] With the API down, a production build fails instead of deploying an empty Resources section.
- [ ] `src/features/docs/articles/` is gone.
