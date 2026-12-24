# 06 — Jalankan komentar otomatis lalu retry tahap gagal saja

**What to build:** satu Start Auto Post menyelesaikan main→comment otomatis; kegagalan komentar dapat di-retry sendiri atau diselesaikan manual tanpa main post duplikat.
**Blocked by:** 04 dan 05.
**Status:** resolved (2026-12-24)

## Vertical slice

Verified comment adapter + persistent chain/reconciliation → retry/status API → per-stage actions/results → full flow tests and QC.

## Steps / TDD

1. RED main accepted not yet published→no comment; main completed→one comment with parent binding and exact shared composed text; repeated sync→no duplicate.
2. Provider adapter uses confirmed parent ID/permalink requirements from01. Do not treat comment as independent top-level post. Same target account/integration, revalidate connection before comment dispatch.
3. Durable runner claims comment after confirmed main evidence; chain intent persists even browser closed. Old legacy auto main must not silently gain new comment intent.
4. Known terminal comment failure shows partial success + Coba Lagi Komentar + Manual Post targeted to comment. Uncertain timeout shows Perlu diperiksa and no retry/manual overwrite until reconciliation.
5. Retry route and service guard main complete, comment eligible, connected active account, locked snapshot. Never call main submit. Reconciliation existing comment evidence finalizes without resubmitting.
6. Comment URL/time completes stage, queue and UI; main Unggahan unchanged. No comment pseudo-Unggahan. Rate-limit backoff persisted/safe; do not hammer API on each render.
7. Display all stage evidence/error messages, maintain single-open accordion and accurate Stepper projection.

## Acceptance criteria

- [ ] One click schedules BOTH main and comment, no second human click for happy path.
- [ ] Main fails→comment not attempted; main succeeds/comment fails→main URL/time retained.
- [ ] Comment-only retry sends exact same locked text/products and correct parent; one main provider call total.
- [ ] Main auto/comment manual definitively failed flow works with zero extra auto sends.
- [ ] Ambiguous comment outcome blocks duplicates, then reconciles published evidence into complete.
- [ ] Page reload/process restart between stages resumes chain once.
- [ ] Missing comment permalink/time never labeled complete; provider gaps remain blocked as01 specifies.
- [ ] Unlink/demotion/archive between stages prevents unauthorized new dispatch; main success preserved.
- [ ] Simultaneous retry/sync/manual request resolved via claim/revision, no lost result.
- [ ] Shopee never receives comment job or provider call.

## Tests/QC

Fakes include queued, published, rejected, network error, duplicate callback/poll, late response, 429, missing time/link. Assert provider call counts/payloads plus persisted outcomes. UI partial/failure/retry/manual/unknown and reload verified via API readback. No real post without separate approval. Don't call capability verified until01 evidence and local adapter tests support it.

## Comments

- 2026-12-24: Threads mengirim root + balasan bersama (ADR-0039); komentar HP lewat ADR-0085; Facebook lewat Buffer tetap manual sesuai keputusan. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
