# Lean plan: handoff (2026-11-07)

Plan: `docs/lean-plan.md`. Branch `feature/resources-cms` is at **phase 5 done**, and every phase on it passed the
§5 checks.

## Done (one commit each)

| Phase | Commit     | Notes                                                                                     |
| ----- | ---------- | ----------------------------------------------------------------------------------------- |
| 1     | `aacb6998` | Leaf apps/packages, also `mcpb`; CLI `pages` command; `PREVIEW_TOKEN` → `DRAFT_TOKEN`      |
| 2     | `bde43270` | Billing + PostHog. Migration 0050. `VERSION_RETENTION_DAYS` (30) / `ASSET_STORAGE_BYTES` (50 GiB) |
| 3     | `94b7e837` | Password-only, no email. Migration 0051. `user:create --workspace --role`                 |
| 4     | `bc2856c7` | Search + AI, Typesense. Migration 0052. `assets.findDuplicate` replaces asset search       |
| 5     | `9f6cefbc` | MCP + OAuth provider. Migration 0053                                                      |

Checks after each phase: typecheck, lint (0 errors), build (backend/worker/web), wrangler dry run,
markdown and resources-api tests, a fresh-DB migrate plus `user:create`, a seed dry run and a real seed, and an
editor smoke test over CDP (`/tip` and `/output`, exit with the keyboard, publish in the UI). The smoke test also
confirmed that the webhook succeeds, the Resources API serves the edit and the build hook is called.

## Phase 6: in progress on `wip/lean-phase-6` (does not compile)

Done there:

- Native **Groups panel**: `apps/web/src/pages/workspace/side-panel/groups/`, the menu item "Resource groups" and
  `?lp=groups`. Smoke-tested; it lists the 3 seeded groups.
- Deleted: the extension system (backend, worker, server, contracts, web), `packages/public/{cli,extensions}`,
  `packages/templates`, `packages/robox/extension`.
- Removed extension webhooks (endpoint `kind`/`extensionID`), lifecycle events, the extension principal, the CLI
  contract meta, and **publishable keys** (key `kind`, collections, origins, `value`, `extensionID`).
- Contracts, server and worker typecheck. The backend typechecks except for one error, in `lib/data/api-key.ts`.

Still to do on that branch:

1. `packages/private/contracts/src/api/keys.ts`: remove `publishableFields` and `kind` from create and update.
2. `apps/backend/src/lib/security/crypto.ts`: `generateKeyValue()` without `KeyKind`. Drop the now-unused
   `encrypt`/`decrypt`.
3. Web: remove the extension imports in `app.tsx`, `routes.ts`, `layout.tsx`, `menu.tsx`, `right-side-panel.tsx`,
   `side-panel/index.tsx`, `settings/layout.tsx`, `settings-menu.tsx`, `collaborative-editor-pane.tsx`,
   `use-*-menu.tsx`, `lib/navigation/{route-extension,extension-page-highlight}.ts`, the `"extensions"` role
   permission, and `PUBLIC_EXTENSIONS_ENABLED`. Make the key UI secret-only (`settings/key`,
   `api/credentials-section`, `lib/data/api-keys.ts`, `browser-access-section.tsx`).
4. `drizzle-kit generate`, then hand-edit the result. Delete `webhook_endpoints` rows with `kind='extension'` first.
   Drop the extension tables and the key columns. Remove `extensions` from the `permission` enum (array column,
   as in 0050). Drop the `key_kind` and `extension_permission` types.
5. Env and compose: `EXTENSIONS_*`, `PUBLIC_EXTENSIONS_ENABLED`, `MAX_EXTENSIONS_PER_WORKSPACE`.
6. Run the checks, then commit as phase 6.

Phases 7 (regenerate the SDK/OpenAPI, config cleanup, one Redis) and 8 (sweep, README) have not been started. The
SDK is still generated from the pre-lean API, so regenerate it in phase 7.

## Notes

- The background queue keeps its Redis name `search-indexing` on purpose; the constant is `BACKGROUND_QUEUE_NAME`.
- Your local `.env` was updated alongside `.env.example`, with a backup in the session scratchpad.
- The Typesense dev container may still be running. Run `docker compose -f compose.dev.yaml up -d --remove-orphans`
  to drop it.
- Existing issue: the seed fails on "Assembling your Ro/Box" because names can't contain `/`.
- Smoke harness (session scratchpad): `smoke.sh all|down` uses the `andesine_check` DB and Redis DB 7, ports
  43210/43211/43220. It needs headless Chrome on 9333.
