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
| `apps/resources-api`      | Cloudflare Worker the website calls; webhook receiver; seed script              |
| `packages/private/*`      | Shared contracts, server code, document model, editor, UI components, styles    |
| `packages/public/*`       | Typed API client (`@andesine/sdk`) and document converters (private packages)   |
| `packages/robox/markdown` | Ro/Box Markdown converter used by the Resources API and the seed                |

Services: PostgreSQL, one Redis (caches, sessions, collaboration and job queues) and, for images, an S3-compatible
bucket.

## Local development

Requires Node.js 24, pnpm (see `packageManager` in `package.json`) and Docker.

```sh
cp .env.example .env              # then fill in SECRET and ENCRYPTION_KEYS, and use the local URLs it lists
pnpm install
pnpm services                     # Postgres on 43214, Redis on 43215 (compose.dev.yaml)
pnpm db:migrate
pnpm user:create you@example.com "Your Name" --workspace "Ro/Box" --role Admin
pnpm dev                          # web on PUBLIC_APP_HOST, API on PUBLIC_API_HOST
```

There is no sign-up and no email: accounts are created with `pnpm user:create`, which asks for a password.

To fill a workspace with the website's existing articles and set up the webhook, see **Seed** in
[docs/resources-cms.md](docs/resources-cms.md).

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm build
pnpm --filter @robox/resources-markdown test
pnpm --filter @robox/resources-api test
```

After changing an API contract, run `pnpm api:generate` to export `openapi.json` and regenerate the SDK. After
changing a database schema, run `pnpm db:generate`.

## Self-hosting

`compose.yaml` runs Postgres, Redis, migrations, the backend, the worker and the web app. Configure it through
`.env` (see [.env.example](.env.example)). Backend and worker must share `ENCRYPTION_KEYS`, `REDIS_URL`, the
storage settings and `VERSION_RETENTION_DAYS`. The Resources API deploys separately with Wrangler; its settings are
in [docs/resources-cms.md](docs/resources-cms.md).

## License

As the upstream project: AGPL-3.0 by default, with MIT or other licenses where a subdirectory's license file or a
file header says so (e.g. `packages/public/*` are MIT). See [LICENSE](LICENSE).
