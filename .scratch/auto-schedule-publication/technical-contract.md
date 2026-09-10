# Technical contract — proposed execution baseline

2026-09-10. Companion to spec; engineering choices below are proposals, not implemented APIs. Ticket 01 closes explicit gates before dependent work. No production credentials/data in findings.

## Data ownership

### Publication draft: one per Content

Proposed additive table `auto_schedule_publications`:

| Field | Contract |
|---|---|
| contentId | PK/FK Content; one shared draft; follow existing Content deletion safety, no accidental cascade of live work |
| caption | non-null string; shared, no automatically inserted affiliate URL |
| commentText | non-null string; free text only |
| revision | non-null integer optimistic concurrency token |
| lockedAt | nullable instant; immutable once accepted start/manual record succeeds |
| lockedByMemberId | nullable valid actor for audit, not synthetic dev FK |
| snapshot | nullable JSON/typed validated object, immutable after lock |
| legacyReviewReason | nullable reason requiring migration review |
| createdAt / updatedAt | instants |

Snapshot version 1 contains caption, commentText, ordered products `{productId, productName, affiliatePlatform, affiliateAccountId, affiliateUrl}`, composedComment, media descriptors in Content order, source revision. Store product label/link values as historical strings; a deleted/renamed registry item must not rewrite historical copy. Do not persist credentials. Preserve original media key descriptors even when URLs are refreshed; temporary provider URLs must not become permanent evidence. Content media cannot silently change between targets after start: preflight compare snapshot descriptors; block divergent dispatch, not quietly publish different assets. Do not implement a global Content edit ban in unrelated pages.

Before lock, resolve product order from current Content relations, not stale queue `productIds`. The snapshot resolver requires active registered affiliate links; null/deleted/malformed products cannot disappear silently. Registry supports max one link per product+commerce platform, so there is no target-account affiliate selection to guess. Product affiliate ownership may differ from publishing account; do not rewrite it to match publishing username.

### Stage progress per queue target

Proposed additive `auto_schedule_stages`, unique `(queueId, kind)` where kind=`main|comment|cart`:

- id, queueId FK, kind.
- status: `pending|submitting|progress|completed|failed|unknown|not_applicable|legacy_unverified`.
- method: nullable `auto|manual`.
- attemptToken (unique for current dispatch), attemptNumber, claimedAt, externalId nullable.
- publishedUrl nullable, publishedAt nullable instant, timePrecision nullable `instant|date|unknown` for history.
- failureCode/failureMessage nullable; recordedAt/recordedByMemberId for manual attestation.
- cartConfirmed boolean nullable (Shopee only); no invented cart URL/time of platform action. recordedAt is attestation time, NOT claimed cart creation time.

Use SQL uniqueness/check constraints where straightforward, runtime discriminated unions for kind-specific invariants. No new generic attempts/event-sourcing subsystem unless provider investigation proves it necessary. Keep existing queue main external ID/URL/Unggahan fields as compatibility mirrors until all existing consumers migrate together; define one write service so two sources cannot diverge.

### Invariants

- Threads/FB main completed requires URL + actual timestamp (legacy date precision allowed and labeled); comment completed requires permalink + actual timestamp.
- Comment dispatch/completion requires main completed and comment time >= main time. Parent external ID binding required for automated reply.
- Shopee comment=`not_applicable`; cart only by manual attestation in this scope. Shopee finish requires confirmed cart + main result in same validated manual-record transaction.
- One main Unggahan per queue target. Main success creates/reuses it before comment completion. Comments/cart never create Unggahan rows.
- Main success cannot regress because comment failed or connection check errored.
- No completed stage dispatched again. Corrections update result in place; preserve shared snapshot.
- Ambiguous request outcome blocks auto retry AND manual claim until reconciled/explicitly resolved, avoiding duplicate action.
- Overall queue compatibility: all applicable completed → completed; any submitting/progress/unknown → progress; known retryable failure → failed; else pending. Legacy-review state represented separately. UI labels derived from stages, not four-state enum alone.
- Existing left chips/filter may need minimal data mapping changes to reflect partial completion, but do not restyle cards/layout.

## State transition matrix

| From | Event | To | Guard/effect |
|---|---|---|---|
| pending / failed | auto accepted | submitting | authorized, connected, contract supported, preflight valid, atomic claim + shared lock |
| submitting | provider accepts + handle | progress | persist matching attemptToken only |
| submitting | proved pre-send rejection | failed | no side effect occurred; retry allowed |
| submitting | timeout/crash/uncertain response | unknown | preserve intent; reconcile; no blind retry |
| progress / unknown | confirmed published + evidence | completed | guarded finalize + main Unggahan transaction; enqueue/claim comment if auto intent applies |
| progress / unknown | authoritative terminal rejection | failed | provider error evidence, not just network failure/404 |
| pending / failed | valid manual result | completed | main exists for comment; atomically lock first manual record and save |
| completed | correction | completed | same record; no automatic repost; validate dependent date ordering |
| any | forged cross-platform/kind request | unchanged | 400/409, no side effect |

Once auto intent is accepted, snapshot remains locked even if provider later rejects. Validation failure before claim leaves draft unlocked. All transitions compare current persisted state/attempt token. Polling stale attempt must not overwrite manual correction or newer outcome.

## Proposed HTTP contract (dashboard-only)

Retain existing base routes where practical. New names below are explicit proposed contract to adopt consistently; do not ship mismatched client/server keys.

### GET `/api/auto-schedule`

Require existing dashboard auth. Preserve rows/backlog fields consumed by panel; extend grouped Content response with `publication: {caption, commentText, revision, lockedAt, links, previewComment, missingProducts, legacyReviewReason}`; each row includes `stages[]`, `overallLabel`, `autoAvailability: {ready, reasonCode, reason, supportedStages}` and main Unggahan ID. Return server-derived availability; no secrets. GET never submits posts or silently locks/migrates conflicting data.

### PATCH `/api/auto-schedule/publications/[contentId]`

New shared editor route. Body `{caption: string, commentText: string, expectedRevision: number}`. 200 canonical draft+revision; 400 field validation; 404 no eligible Content; 409 locked/stale/legacy review. 401/403 auth/role. Ignore neither forged `links` nor caption-per-row overrides: reject unsupported write fields clearly. No user-supplied snapshot trusted.

### POST `/api/auto-schedule/approve`

Compatibility shape `{ids: [queueId], expectedRevision: number}`; new UI sends one ID. For this new flow reject multiple IDs rather than silently running a bulk path (or retain old API separately only after auditing callers; no undocumented bulk semantics). Return 202 `{ok:true, row, publication, operationId}` after durable acceptance, not after merely enqueuing in browser memory. Persist auto intent meaning main→comment. Already accepted/completed request returns current status without another provider call. Stale draft 409. Unavailable account/platform 409 with reason. First-start missing products 422 with product IDs if stricter-lock gate approved. Do not return success if DB intent failed.

### POST `/api/auto-schedule/[id]/retry-comment`

Explicit comment-only intent, same auth/availability/claim rules. Only main completed + comment confirmed failed/pending manual-assisted case if supported. Main dispatch must never be called. Unknown/progress 409. Return durable acceptance/current state.

### POST `/api/auto-schedule/report-manual`

Body union:

- main Threads/FB: `{id, stage:'main', url, publishedAt, expectedRevision}`.
- comment Threads/FB: `{id, stage:'comment', url, publishedAt}`.
- Shopee main: `{id, stage:'main', url, publishedAt, cartConfirmed:true, expectedRevision}`.

`publishedAt` ISO string with explicit timezone; UI converts WIB input to instant. Server rejects naive date-only new submissions. Keep optional existing PIC/music/notes fields if still surfaced; map explicitly rather than dropping old correction metadata. Caption is no longer accepted here; it comes from locked/shared draft. Keep prior legacy handler contract only behind explicit migration adapter if caller audit finds consumers; no silent dual meaning of `uploadedAt`.

200 `{ok:true,row,publication,unggahanId}`; validations 400/422; missing row404; conflict/inflight409; role403. For already completed stage, same route can correct URL/time in place (no new record) unless provider reconciliation is currently owning it; add expected stage revision or compare token to avoid correction races.

### Reconcile

Existing PATCH `/approve` can remain authenticated manual refresh/reconciliation trigger, but cannot be the only way stage two advances. Durable runner/provider callback must reuse same service. Do not add a public callback without verifying provider signing/auth, replay defense, request limits and deployment support. Polling GET must not mutate publication. Persist retry/backoff and attempt claims outside browser.

## Concurrency / failure acceptance tests

1. Two staff start same target: only one stage claim and one provider side effect.
2. Two targets same Content start different revisions: one immutable shared snapshot; stale revision rejected, never two captions.
3. Save races start: either save commits first and start must acknowledge its revision, or start locks first and save409. No last-write-wins over lock.
4. Database rejects lock/intent: zero provider calls.
5. Process dies after provider accepts before ID persisted: unknown intent recovered, not pending reset. No timeout-to-failed shortcut.
6. Provider response old attempt arrives late: cannot overwrite newer persisted result.
7. Main completion repeated/webhook replay: one Unggahan, one comment dispatch.
8. Manual main then manual comment: no auto side effect. Auto main then manual comment after definite failure: no duplicate main.
9. Page closes after accepted main: durable mechanism still advances comment.
10. Provider published but missing URL/time: waiting evidence, never fabricated complete.

## Migration / unresolved gates

Ticket 01 must decide and document policy BEFORE migration code:

- Pending rows with differing captions: preserve originals and expose review, do not choose arbitrarily. Agreement on which becomes shared copy required.
- Completed historical main: keep legacy caption/URL/Unggahan; comment/cart=`legacy_unverified`, NOT completed. Must not auto-create comments on historical posts without explicit intent. Decide whether legacy Content remains read-only until resolved or gains reviewed shared snapshot for remaining targets.
- Historical in-flight: keep handles; finish/reconcile original main before enrolling in new chain; never auto-send comment just because old main completes.
- Missing affiliates plus first Shopee/manual lock: strict complete-snapshot gate proposed; user must confirm tighter prerequisite.
- Commerce platform for shared affiliate list: Shopee proposed; confirm rather than hardcode both providers.
- Provider contract: media upload/ref shapes, main/comment parent identifiers, actual published times, permalinks, idempotency key/lookup, failed/queued states, pagination, rate limit, auth, and durable callbacks/polling. Read-only documentation first; no real test post without separate authorization.
- Same main URL correction after comment exists: reject if it changes parent identity unless corresponding comment evidence is corrected coherently; do not leave comment attached to another post.

Migration must be additive/re-runnable safely through standard Drizzle pipeline, preserving row counts/IDs/evidence. Do not reuse stale SQLite backups. Snapshot old rows in fixtures, run migrate locally in isolated DB, compare retained data. Production backup and deploy are separate authorized operations.

## Security and operational boundaries

Mutations require editor with fresh role, GET auth. Recheck active account+provider integration platform immediately before dispatch; cached UI green is not authorization. `unknown`/`broken` mapping not ready. Mapping change/unlink during claim must not dispatch using a different account; capture intended account/integration and revalidate. No tokens in logs/docs. No arbitrary URL fetch. Content media follows existing storage paths; provider fetch reachability must be validated without changing global storage/provider config.

No unrelated Hermes OpenAPI edits for dashboard-only endpoints. If new agent endpoints are actually added (not in scope), update agent spec/brief per repo rules. Document dashboard contracts here and in API tests; do not pretend absent agent OpenAPI entry is automatically a bug.
