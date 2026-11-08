# Lean plan: handoff (2026-11-08)

Plan: `docs/lean-plan.md`. **All eight phases are done** on `feature/resources-cms`, and every phase passed the §5
checks.

## Done (one commit each)

| Phase | Commit     | Notes                                                                                             |
| ----- | ---------- | ------------------------------------------------------------------------------------------------- |
| 1     | `aacb6998` | Leaf apps/packages, also `mcpb`; CLI `pages` command; `PREVIEW_TOKEN` → `DRAFT_TOKEN`             |
| 2     | `bde43270` | Billing + PostHog. Migration 0050. `VERSION_RETENTION_DAYS` (30) / `ASSET_STORAGE_BYTES` (50 GiB) |
| 3     | `94b7e837` | Password-only, no email. Migration 0051. `user:create --workspace --role`                         |
| 4     | `bc2856c7` | Search + AI, Typesense. Migration 0052. `assets.findDuplicate` replaces asset search              |
| 5     | `9f6cefbc` | MCP + OAuth provider. Migration 0053                                                              |
| 6     | `227a276e` | Extension system, publishable keys; native Groups panel. Migration 0054                           |
| 7     | `ffbb0ee3` | SDK/OpenAPI regenerated; SDK and converters private; one Redis (`QUEUE_REDIS_URL` removed)        |
| 8     | `04876080` | Unused deps and dead modules removed; formatting; README and `resources-cms.md` rewritten         |

Checks after each phase: typecheck, lint (0 errors), build (backend/worker/web), wrangler dry run,
markdown and resources-api tests, a fresh-DB migrate plus `user:create`, a seed dry run and a real seed, and an
editor smoke test over CDP (`/tip` and `/output`, exit with the keyboard, publish in the UI). The smoke test also
confirmed that the webhook succeeds, the Resources API serves the edit and the build hook is called.

## Follow-ups (not in the plan)

- The seed fails on "Assembling your Ro/Box" because content names can't contain `/`.
- About 240 exports are used only inside their own file. They are harmless; drop `export` when touching those files.
- `docs/resources-cms-plan.md` is the historical build plan and still describes the extension-based Groups panel.

## Notes

- The background queue keeps its Redis name `search-indexing` on purpose; the constant is `BACKGROUND_QUEUE_NAME`.
- Your local `.env` was updated alongside `.env.example` (phase 6 dropped `EXTENSIONS_*`, phase 7 `QUEUE_REDIS_*`).
- The local dev database `andesine` is at migration 0054. The dev Redis was recreated with AOF in phase 7, so
  existing sign-ins and any queued jobs were dropped.
- Smoke harness (session scratchpad): `smoke.sh all|down` uses the `andesine_check` DB and Redis DB 7, ports
  43210/43211/43220. It needs headless Chrome on 9333.
