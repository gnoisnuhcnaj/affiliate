# Code map — live checkout inspected 2026-09-10

These are navigation pointers, not timeless API guarantees. Read current files before edits; root project `/Users/janchunsiong/affiliate-livougroup`, branch main inspected at `4571429`. Do not use stale agent worktrees; project says no worktrees. All implementation is PAUSED.

## UI

- `app/(app)/auto-schedule/page.tsx`: route; correct URL `/auto-schedule`, not `/autoschedule`.
- `components/auto-schedule-panel.tsx:106`: parent, self-fetch state, grouped Content selection, layout/filter, `engineConfigured`. Parent reload callbacks must update self-fetched state; router.refresh alone insufficient.
- `components/auto-schedule-detail.tsx:25`: right pane to change; old approve action around133 gated only on busy/global configured. Replace per-row caption editing with shared draft and single-open accordion, preserve shell.
- `components/auto-schedule-manual-dialog.tsx`: existing manual fields and submit; migrate contract synchronously with route.
- `components/auto-schedule-types.ts`: client queue view and status labels.
- `components/auto-schedule-content-card.tsx`: left cards; do NOT redesign. Minimal status mapping only if necessary.
- `components/auto-schedule-summary.tsx`, `auto-schedule-backlog-dialog.tsx`: preserve summary/TikTok source backfill.
- `components.json`: radix-nova, lucide, @reui registry already configured. `components/reui/icon-tile.tsx` existing; accordion/stepper not installed at planning time. See component reference for exact verified names/commands.

## Domain rules and persistence

- `lib/auto-schedule.ts:25`: target constants threads/facebook/shopee; `:40` source chip order; `:51` API-served threads/facebook.
- `lib/auto-schedule.ts:135` buildQueue, `:199` approveRows, `:250` syncRows. Existing injected client seam useful, but pure array transformation alone cannot supply atomic DB claims.
- `lib/auto-schedule.ts:226`: existing submit only integrationId/content/scheduledAt NOW, omits media. `:237`, `:260`, `:277`: caught errors/missing fetch become failed; MUST NOT inherit retry-unsafe network semantics in new orchestration.
- `lib/api-auto-schedule.ts:49` upsertQueueRows application dedupe, `:76` list, `:81` get; `:87` recordSubmission, `:100` recordCompletion, `:118` recordFailure currently unconditional writes. Guard through single transactional new service.
- `lib/api-auto-schedule.ts:152` countActiveRowsForContent filters API platforms; audit partial/unknown stage mapping when preserving deletion guard.
- `lib/api-auto-schedule.ts:241` recordManual currently creates/updates Unggahan then marks entire queue completed, not enclosed in one transaction. Fix in stage service, don't rely on route comment claiming atomicity.
- `lib/api-auto-schedule.ts:310` linkAccountToIntegration resets connection unknown; `:354` recordConnectionStatuses; ID presence != verified readiness.
- `lib/api-auto-schedule.ts:378` buildQueueForContent insert-only; preserve dedupe and no user edit overwrite.
- `lib/queue-build.ts`: DB candidate composition/source TikTok, product ordering; direct Shopee link presently used, not strict affiliate resolver.
- `lib/products.ts`: effectiveProductLinks has direct-link fallback; DO NOT globally change it for this feature. Add narrow strict resolver for publication snapshot using registry.
- `db/schema.ts:324`: productAffiliateLinks; unique product+platform and affiliateAccountId. Read constraints before assuming per publishing-account links.
- `db/schema.ts:359`: Unggahan uploadedAt text; preserve historical date-only compatibility while new stage instants capture precise time.
- `db/schema.ts:392` onward: queue table. Additive migrations via drizzle. Read actual whole table first.
- `lib/api-unggahan.ts:29` normalizePostUrl, `:54` detectPlatform, `:128` validateUnggahan, `:284` createUnggahan, `:307` updateUnggahan. Main normalization may drop comment query identity: inspect before reuse.
- `lib/day-window.ts`: WIB day helpers; add narrow instant conversion validation if absent, don't use browser local timezone or ISO day slice.

## HTTP/provider

- `app/api/auto-schedule/route.ts`: GET dashboard payload; not agent endpoint.
- `app/api/auto-schedule/approve/route.ts:26` POST submit, `:110` PATCH sync; around171 old completion uses stored scheduledFor as uploadedAt. New actual provider time must not use this fallback.
- `app/api/auto-schedule/[id]/route.ts`: old caption/date edits; must not bypass shared immutable draft.
- `app/api/auto-schedule/report-manual/route.ts:16`: editor gate, body currently id/link/uploadedAt/caption/music/notes/picMemberId. At38 passes to service; currently errors all400. New stage contract and proper statuses must change client+server together.
- `app/api/auto-schedule/refresh/route.ts` and `backfill-tiktok/route.ts`: preserve source behavior, check no backdoor resets.
- `lib/postnify.ts:62` PostnifyClient; `:72` input includes mediaUrls; `:145` client factory; fetch injection and provider errors. No comment method yet.
- `.scratch/auto-schedule/findings-postnify-api.md`: prior observed API response shapes; read to avoid regressions, but do not treat it as proof of comment support.
- Next installed guide before implementation: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md` and relevant client/server docs. This project warns local Next differs from training.

## Prior tests

- `tests/auto-schedule.test.ts`: buildQueue/approveRows/syncRows fake provider seam.
- `tests/api-auto-schedule.test.ts`: persistence/connection and active-count tests.
- `tests/report-manual.test.ts`: isolated DB manual recording baseline.
- `tests/postnify.test.ts`: adapter fixtures, errors/config.
- `tests/queue-build.test.ts`, `tests/queue-grouping.test.ts`: source build/dedupe/grouping regressions.
- `tests/account-connection.test.ts`, `tests/auto-build-queue.test.ts`, `tests/backfill-tiktok.test.ts`: verify filenames at execution before use.
- New route contract tests necessary: current tests focus lib, so TS/tests can miss multipart/JSON/path mismatches.

## Safety and docs

- `docs/agents/issue-tracker.md`: one spec + individual numbered issues under .scratch.
- `docs/adr/0021-postnify-sebagai-mesin-auto-schedule.md`, `0022-tiga-kelas-mesin-publikasi.md`, `0023-antrean-dibentuk-saat-menulis.md`, `0024-tata-letak-dua-panel-auto-schedule.md`: existing constraints; review before superseding.
- `CONTEXT.md`: terms distinguish Unggahan/main vs Posting Hermes and Link Efektif fallback vs locked publication comment.
- `docs/openapi.json` is agent API spec. Dashboard-only route changes do not automatically warrant adding endpoints to agent tools.
- One process only opens local data/pg. Tests use isolated in-memory/temp DB; user hosts dev server, no background harness kill. No worktree, production writes, seed, commit, push, deployment in this docs session.
