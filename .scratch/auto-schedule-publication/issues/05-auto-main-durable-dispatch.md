# 05 — Kirim posting utama otomatis dengan media dan klaim durable

**What to build:** Start Auto Post hanya menerima akun siap, mengunci materi, mengirim media+caption benar tepat ke target, dan mempertahankan hasil atau ketidakpastian secara durable.
**Blocked by:** 01 dan 03. Dapat dikembangkan setelah03 tanpa menunggu04; integration harus tetap lulus seluruh tests.
**Status:** resolved (2026-12-24)

## Vertical slice

Durable claim/storage + verified provider adapter → start/reconcile API → green/red availability and main step results → fixtures/tests/browser fake provider. Tiket ini membangun fondasi chain; jangan menyatakan feature two-stage selesai sebelum06.

## Steps / TDD

1. RED adapter fixtures dari01 (bukan fabricated external schema), payload media order/parent-independent main; missing credentials/account disconnected no side effects.
2. Availability: server config AND supported platform/media AND active account AND verified connected status/integration correct platform. ID alone insufficient. Unsupported comment chain until06 must be visibly unavailable for full production Start.
3. Atomic transaction resolves shared snapshot, checks revision, claims stage with attempt token, stores auto-chain intent. External IO after commit. No whole-DB transaction across HTTP.
4. Send media snapshot correct single/carousel/reel supported shapes; never degrade silently to text-only. Refresh provider-accessible URLs for same media identity when necessary.
5. Persist acceptance handle. Separate pre-send definitive failure from uncertain sent timeout. Use01 durable runner; no timer inside page or detached handler promise. Reconcile main into one Unggahan with actual evidence.
6. Main succeeded must surface URL/time immediately and pending comment. Keep operation intent durable for06. Failed sync/network lookup does not reset sent stages to retryable failed.
7. Wire availability/reasons and disabled lifecycle into existing platform actions; shared save flushed before start; mismatched revision refetch with warning.

## Acceptance criteria

- [ ] Connected IDs of wrong platform/archived account/missing config never call provider.
- [ ] Green means supported ready, red disconnected/unavailable reason explicit; in-flight status not called disconnected.
- [ ] Exact locked caption plus all intended media sent; no automatic affiliate link in caption.
- [ ] Concurrent starts produce one claim/provider call; two targets share one immutable snapshot.
- [ ] DB claim failure yields no HTTP; HTTP timeout yields unknown without blind retry.
- [ ] Restart recovers durable intent; page closure does not cancel orchestration ownership.
- [ ] PUBLISHED without actual URL/time cannot fabricate complete evidence.
- [ ] Main completion transaction creates/reuses exactly one Unggahan, comment not prematurely completed.
- [ ] Late provider responses cannot overwrite newer attempt/manual data.
- [ ] Old approve/sync paths cannot bypass new guards or submit text-only.

## Tests/QC

Injected fake client/clock tests, simultaneous DB-backed service calls, failure injection before send/after acceptance/before persistence. Route permission/key tests. Browser fake disconnected/ready/sending/unknown/partial states. Do not call production provider to prove visual green. Durable runner config/deploy not applied without authorization.

## Comments

- 2026-12-24: dispatch dengan klaim dan snapshot di `lib/publication-dispatch.ts` / `lib/provider-dispatch.ts`. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
