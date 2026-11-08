# Lean plan: handoff (2026-11-08)

Plan: `docs/lean-plan.md`. Branch `feature/resources-cms` is at **phase 6 done**, and every phase on it passed the
§5 checks.

## Done (one commit each)

| Phase | Commit     | Notes                                                                                             |
| ----- | ---------- | ------------------------------------------------------------------------------------------------- |
| 1     | `aacb6998` | Leaf apps/packages, also `mcpb`; CLI `pages` command; `PREVIEW_TOKEN` → `DRAFT_TOKEN`             |
| 2     | `bde43270` | Billing + PostHog. Migration 0050. `VERSION_RETENTION_DAYS` (30) / `ASSET_STORAGE_BYTES` (50 GiB) |
| 3     | `94b7e837` | Password-only, no email. Migration 0051. `user:create --workspace --role`                         |
| 4     | `bc2856c7` | Search + AI, Typesense. Migration 0052. `assets.findDuplicate` replaces asset search              |
| 5     | `9f6cefbc` | MCP + OAuth provider. Migration 0053                                                              |
| 6     | `227a276e` | Extension system, publishable keys; native Groups panel. Migration 0054                           |

Checks after each phase: typecheck, lint (0 errors), build (backend/worker/web), wrangler dry run,
markdown and resources-api tests, a fresh-DB migrate plus `user:create`, a seed dry run and a real seed, and an
editor smoke test over CDP (`/tip` and `/output`, exit with the keyboard, publish in the UI). The smoke test also
confirmed that the webhook succeeds, the Resources API serves the edit and the build hook is called.

## Phase 6 notes

- Native **Groups panel**: `apps/web/src/pages/workspace/side-panel/groups/`, menu item "Resource groups", `?lp=groups`.
- Keys are secret-only. Migration 0054 deletes extension webhooks, extension-managed keys and publishable keys (their
  values were public), drops the extension tables and key columns, and removes `extensions` from `permission`.
- The editor icon picker's Iconify loader moved to `apps/web/src/lib/icon-masks.ts`.
- Left for phase 7: `packages/public/sdk/src/extensions.ts` (and its rolldown entry), the extension sections of
  `packages/public/README.md`, and the webhook envelope's `app` actor (OAuth apps are gone since phase 5).

Phases 7 (regenerate the SDK/OpenAPI, config cleanup, one Redis) and 8 (sweep, README) have not been started. The
SDK is still generated from the pre-lean API, so regenerate it in phase 7.

## Notes

- The background queue keeps its Redis name `search-indexing` on purpose; the constant is `BACKGROUND_QUEUE_NAME`.
- Your local `.env` was updated alongside `.env.example` (phase 6 dropped the `EXTENSIONS_*` block).
- The local dev database `andesine` was still at migration 0049 on 2026-11-08. 0050–0054 apply cleanly to a copy
  of it; run `pnpm --filter @andesine/backend db:migrate` to bring it up to date.
- Existing issue: the seed fails on "Assembling your Ro/Box" because names can't contain `/`.
- Smoke harness (session scratchpad): `smoke.sh all|down` uses the `andesine_check` DB and Redis DB 7, ports
  43210/43211/43220. It needs headless Chrome on 9333.
