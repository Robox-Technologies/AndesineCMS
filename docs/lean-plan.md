# Lean CMS: removal plan

**Goal:** strip this Andesine fork down to what the Ro/Box Resources CMS uses. The aim is less code to maintain, fewer
services to run, a smaller web bundle, and fewer settings screens.

**Approach:** remove whole features in phases, starting with self-contained ones. After each phase, run the
checks in §5 so a broken removal is caught in the phase that caused it. Old database migrations stay. Tables that are
no longer used are dropped by new migrations.

Sizes below count `.ts`/`.tsx` lines, excluding `node_modules` and build output. Measured 2026-11-07.

---

## 1. What we use (keep)

| Area                                                                   | Why                                                                    |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Web app: explorer, editor, schemas, versions, publishing menu          | Editing and publishing articles                                        |
| Editor + Ro/Box built-ins                                              | Callout, Output, website styling, escape keys                          |
| Real-time collaboration (Hocuspocus + Yjs + Redis)                     | The editor is built on it; removing it would mean rewriting the editor |
| Collections, entries, schemas, schema migrations, versions             | The content model                                                      |
| Publishing channels + content delivery API                             | The website's build reads the `published` channel                      |
| Image assets (S3)                                                      | Images in articles                                                     |
| Webhooks                                                               | Rebuild trigger and unpublish-on-delete                                |
| API keys (secret keys only)                                            | Seed, Resources API                                                    |
| Memberships + roles                                                    | Editor / Publisher roles                                               |
| Password auth + `pnpm user:create`                                     | Agreed earlier: no sign-up, no OTP                                     |
| Worker: webhook delivery, schema migrations, image processing, cleanup | Background work the above needs                                        |
| `@andesine/sdk`, `@andesine/converters` (as internal packages)         | Used by `apps/resources-api` and the seed                              |
| `apps/resources-api`, `packages/robox/*`                               | The Ro/Box layer                                                       |

## 2. What we remove

### 2.1 Certain (nothing in our flow uses them)

| Remove                                                                                                        | Size              | Notes                                                                 |
| ------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------- |
| `apps/landing`                                                                                                | 3.4k              | Andesine marketing site                                               |
| `apps/edge`                                                                                                   | 0.2k              | Worker that serves the landing site in front of the app               |
| `apps/usage-report`                                                                                           | 0.4k              | Stripe usage reporter                                                 |
| Billing (Stripe): backend, web settings, plan limits, metering                                                | 3.3k              | Every "Pro" check becomes always-on                                   |
| `packages/public/pages`, `packages/templates/pages`, `packages/public/ui`                                     | 13.7k             | Andesine Pages, a docs-site generator. The Ro/Box website is separate |
| PostHog analytics (backend + web)                                                                             | 0.2k + config     |                                                                       |
| Onboarding example content ("Getting started" collection)                                                     | 0.4k              | Seeded into every new workspace                                       |
| Social sign-in (Google/GitHub), passkeys, review account, `OPENAI_APPS_CHALLENGE`, `GLAMA_CLAIM`              | part of 1.6k auth | Password-only was already decided                                     |
| Publishable (browser) keys                                                                                    | part of keys      | The website reads through the Resources API with a secret key         |
| `release/`, `.github/workflows/*` (npm, MCP bundle publishing), CHANGELOGs, public LICENSE/README boilerplate | —                 | Nothing is published                                                  |
| `.claude-plugin`, `.cursor-plugin`, `gemini-extension.json`, `plugins/andesine`                               | —                 | Andesine's own agent plugins                                          |
| `apps/resources-api` leftovers: `PREVIEW_TOKEN` naming                                                        | —                 | Renamed to `DRAFT_TOKEN`                                              |

### 2.2 Decided (2026-11-07)

| Feature                                                                                                                    | Size                                                                                           | Decision                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Extension system**: sandbox, registry, install and settings pages, extension keys, CLI, `@andesine/extensions`, template | ~35k (backend 3.6k, web 8.4k, contracts 2.9k, server 1.3k, CLI 16.8k, SDK 1.9k, template 0.5k) | **Remove.** The Resource groups panel becomes a native panel in the app                                                                                  |
| **Search + AI**: Typesense, semantic search, "Ask AI" answers, AI image descriptions, search dialog, image search          | ~3.7k + Typesense service + OpenAI key                                                         | **Remove entirely.** The explorer tree is the way to find content                                                                                        |
| **MCP + agent access**: MCP server, OAuth provider for apps (CIMD), device auth, MCP bundle                                | ~2.3k + OAuth tables                                                                           | **Remove**                                                                                                                                               |
| **Email**: nodemailer, Resend/SMTP, React email templates                                                                  | ~0.6k + deps                                                                                   | **Remove.** Invites are shared as links, and passwords are reset with `pnpm user:create`                                                                 |
| **Multiple workspaces / personal workspaces**                                                                              | small, but spread through the app                                                              | **Keep multi-workspace internally**, **but** stop creating a personal workspace per user, add `user:create --workspace --role`, and hide "New workspace" |
| **Groups and restricted collections**                                                                                      | spread through policy code                                                                     | **Keep for now; revisit later** (high risk, little gain)                                                                                                 |

## 3. Optimisations alongside the removals

- **One Redis instead of two.** The Hocuspocus cache and the BullMQ queue can share one instance with separate key
  prefixes. That's one fewer container.
- **Typesense container gone:** docker compose goes from 4 services to 2 (with the Redis merge).
- **Web bundle:** dropping the extension sandbox, PostHog, search, billing and the Pages UI shrinks it. Measure
  `apps/web` build size before and after.
- **Smaller dependency tree:** drop `posthog-*`, `stripe`, `typesense`, `openai`, `@better-auth/passkey`,
  `@better-auth/oauth-provider`, `@better-auth/cimd`, `@modelcontextprotocol/sdk`, `nodemailer`, `@react-email/*`, and the
  Astro and landing dependencies. Then `pnpm install` and confirm the lockfile shrinks.
- **Fewer settings screens:** Billing, Extensions, Extension keys, Publishable keys and Personal OAuth apps go.
- **Config:** `config-schema.ts` and `.env.example` lose the variables above, so startup validates only what we use.

## 4. Phases

Each phase is one commit. Phases 1–3 are independent of each other.

| #   | Phase                                 | Contents                                                                                                                                                                                                                                                                                                    | Risk                                                                                              |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | **Leaf apps and packages**            | `apps/landing`, `apps/edge`, `apps/usage-report`, Pages + UI + Pages template, plugins, release, workflows, root scripts (`dev:landing`, `deploy:edge`, …)                                                                                                                                                  | Low: nothing imports them                                                                         |
| 2   | **Billing + analytics**               | Stripe services, router, webhook, web billing settings, plan gating (everything "Pro"), metering, PostHog. Migration drops the billing and usage tables                                                                                                                                                     | Medium: plan checks are scattered                                                                 |
| 3   | **Auth + email trim**                 | Social providers, passkeys, review account, verification leftovers, all email sending and templates. Personal workspace creation goes, and `user:create --workspace --role` is added                                                                                                                        | Medium: sign-in is critical, so test it thoroughly                                                |
| 4   | **Search + AI**                       | Typesense client, worker search jobs, AI answers, asset analysis, search dialog, image search, compose service, config. Migration drops the analysis tables                                                                                                                                                 | Medium                                                                                            |
| 5   | **MCP + OAuth provider**              | `packages/private/mcp`, `mcpb`, MCP transport, OAuth provider/CIMD, device auth. Migration drops OAuth tables                                                                                                                                                                                               | Medium                                                                                            |
| 6   | **Extension system**                  | First, port the Groups panel to a native left panel in `apps/web`. Then remove extension contracts, backend services, worker registry, web host and settings, CLI, `@andesine/extensions`, template, and the `snippets` contribution (the built-in Ro/Box items stay). Migration drops the extension tables | Highest: the largest change, and the editor's element-view interface stays (the built-ins use it) |
| 7   | **SDK/contracts regenerate + config** | Regenerate the OpenAPI spec and SDK, remove dead config and `.env.example` entries, merge to one Redis, and drop the publishing scaffolding from `packages/public/*`                                                                                                                                        | Low                                                                                               |
| 8   | **Final sweep**                       | `knip`-style unused-export and unused-dependency check, lint, docs update (`resources-cms.md`, README rewritten for Ro/Box)                                                                                                                                                                                 | Low                                                                                               |

## 5. Checks after every phase

1. `pnpm install` succeeds, and `pnpm typecheck` passes across all packages.
2. `pnpm lint` reports no errors.
3. `pnpm build` succeeds for backend, worker and web, and `wrangler deploy --dry-run` for the Resources API.
4. Tests: `@robox/resources-markdown` and `@robox/resources-api`.
5. **Fresh database:** `db:migrate` on an empty database, then `user:create`. This catches broken migrations.
6. **Smoke test in the real app** (headless Chrome over CDP, the scripts used earlier):
   - sign in, open an entry, insert `/tip` and `/output`;
   - leave both with the keyboard;
   - publish;
   - confirm the Resources API returns the article and a webhook delivery is recorded.
7. Seed dry run against the local instance.

## 6. What the end state looks like

- **Apps:** `backend`, `worker`, `web`, `resources-api`.
- **Packages:** `contracts`, `server`, `document`, `editor`, `components`, `uno-preset`, `sdk`, `converters`,
  `robox/markdown`.
- **Services:** Postgres, one Redis and S3.
- **Removed:** roughly **55–60k lines** of source (about 40% of the codebase), plus around 15 direct dependencies.

## 7. Not in this plan

- Rewriting collaboration or the editor core.
- Removing multi-workspace support from the database.
- Core file assets (PDF/PPTX/DOCX), which stay on the resources plan (§4 there).
