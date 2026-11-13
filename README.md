# Ro/Box Resources CMS

The content management system for the Ro/Box website's `/resources` section: lesson plans, instructions, Python
guides and any groups added later. Editors write and publish in the web app; the website reads published content
through the Resources API at build time.

It is a trimmed fork of [Andesine](https://github.com/vriteio/andesine) (Vrite v2), reduced to what Ro/Box uses:
collaborative editing, collections and schemas, versions, publishing channels, API keys and webhooks. Billing,
analytics, search and AI, email, social sign-in, OAuth/MCP and the extension system have been removed.

- How the system works: [docs/resources-cms.md](docs/resources-cms.md)
- Build plan and status: [docs/resources-cms-plan.md](docs/resources-cms-plan.md)
- How the fork was trimmed: [docs/lean-plan.md](docs/lean-plan.md)

## What's here

| Path                      | What it is                                                                      |
| ------------------------- | ------------------------------------------------------------------------------- |
| `apps/backend`            | API (Fastify + oRPC), auth, collaboration server (Hocuspocus), DB migrations    |
| `apps/worker`             | Background jobs: webhook delivery, image processing, schema migrations, cleanup |
| `apps/web`                | Editor web app (SolidJS), including the Resource groups panel                   |
| `packages/private/*`      | Shared contracts, server code, document model, editor, UI components, styles    |
| `packages/public/*`       | Typed API client (`@andesine/sdk`) and document converters (private packages)   |
| `packages/robox/markdown` | Ro/Box Markdown converter (no longer used by the website)                        |
| `packages/robox/seed`     | Sets up a workspace's Ro/Box collections and schemas (`pnpm seed`)              |

Services: PostgreSQL, one Redis (caches, sessions, collaboration and job queues) and Garage, an S3-compatible
store for images and files (PDF, PPTX, DOCX).

## Local development

Requires Node.js 24, pnpm (see `packageManager` in `package.json`) and Docker.

```sh
cp .env.example .env              # then fill in SECRET and ENCRYPTION_KEYS, and use the local URLs it lists
pnpm install
pnpm services                     # Postgres on 43214, Redis on 43215, Garage on 127.0.0.1:43216
pnpm storage:init                 # once: the private asset bucket and the app's key (see below)
pnpm db:migrate
pnpm user:create you@example.com "Your Name" --role Admin   # creates the Ro/Box workspace
pnpm seed                         # its collections; needs ANDESINE_ADMIN_KEY in .env (see Seed)
pnpm dev                          # web on PUBLIC_APP_HOST, API on PUBLIC_API_HOST
```

There is no sign-up and no email: accounts are created with `pnpm user:create`, which asks for a password. There is
one workspace, Ro/Box, and every account joins it.

**Asset storage.** Garage keeps the `assets` bucket private: there is no anonymous or website access, its admin API
is off, and only its S3 port is published, on 127.0.0.1. The app's key (`ASSET_S3_ACCESS_KEY_ID`) can read and write
that bucket and nothing else. Browsers get files only through 60-second signed URLs, or through the backend for
published content. `pnpm storage:init` sets this up from `.env` and checks it each run. Generate
`GARAGE_RPC_SECRET`, the key ID and the secret key as `.env.example` describes.

**Seed.** `pnpm seed` sets up the Ro/Box workspace's collections: Resources (with the Lesson Plans, Instructions and
Python Guides groups), Resource Groups, Short Links and Community, each with publishing on and its schema, plus the
Editor and Publisher roles. It creates no articles. It calls the running API (`pnpm dev`) with `ANDESINE_ADMIN_KEY`
from `.env`: an API key created in the workspace's settings with collections, entries, publishing and roles access.
Add `-- --dry-run` to see what it would change.

It is safe to run again: existing collections are kept, and schemas and group settings are only changed when they
differ from `packages/robox/seed/scripts/config.ts`.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm build
pnpm --filter @robox/resources-markdown test
```

After changing an API contract, run `pnpm api:generate` to export `openapi.json` and regenerate the SDK. After
changing a database schema, run `pnpm db:generate`.

## Self-hosting

`compose.yaml` runs Postgres, Redis, Garage, migrations, the backend, the worker and the web app. Garage's S3 port
must be reachable by browsers through an HTTPS proxy; set `ASSET_S3_ENDPOINT` to that address and run
`pnpm storage:init -- --compose-file compose.yaml`. Configure it through
`.env` (see [.env.example](.env.example)). Backend and worker must share `ENCRYPTION_KEYS`, `REDIS_URL`, the
storage settings and `VERSION_RETENTION_DAYS`. The Resources API deploys separately with Wrangler; its settings are
in [docs/resources-cms.md](docs/resources-cms.md).

## License

As the upstream project: AGPL-3.0 by default, with MIT or other licenses where a subdirectory's license file or a
file header says so (e.g. `packages/public/*` are MIT). See [LICENSE](LICENSE).
