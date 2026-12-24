# 03 — Catat posting utama manual dan kunci materi bersama

**What to build:** editor mencatat main Threads/Facebook dengan URL/waktu WIB; satu Unggahan tercipta dan shared copy terkunci, sementara komentar tetap belum selesai.
**Blocked by:** 02.
**Status:** resolved (2026-12-24)

## Vertical slice

Stage persistence + shared atomic lock → manual service/API → manual dialog + ReUI stepper result → database/browser tests.

## Steps / TDD

1. RED manual main tests: URL/time required; transaction rollback; lock once; one Unggahan; comment pending; invalid/stale input unchanged; duplicate submission idempotent.
2. Add per-stage records/constraints and existing queue projection through one service. Migrate historical evidence per01; no invented comment/cart/time precision.
3. Main manual transaction validates row/account/Content, shared revision and complete snapshot policy; locks draft + stores main result + creates/reuses Unggahan atomically. Adapt Unggahan helpers to accept transaction context where needed; don't nest independent commits.
4. Replace main dialog caption field with locked/shared text display (not editable override). URL and WIB datetime fields FieldError; save enabled until request in flight. Retain PIC/music/notes if present, untouched metadata preserved.
5. Add main result and pending comment step in open platform. Source stage status from server, not Stepper click. Return/refetch canonical group and invoke parent reload callback.

## Acceptance criteria

- [ ] Main URL+actual manual time saved, main completed/comment pending, queue NOT completed.
- [ ] Exactly one Unggahan appears for repeated same manual result; correction modifies same Unggahan.
- [ ] First valid result locks caption/comment/link snapshot across all targets; failures/stale save do not lock.
- [ ] Attempt to edit locked copy through any old/new route409; different platform uses same snapshot.
- [ ] Future/invalid time rejected; browser timezone does not change WIB meaning.
- [ ] Submitted url rejects wrong platform and unsafe schemes; no arbitrary server fetch.
- [ ] DB error leaves neither orphan Unggahan nor locked-only partial success.
- [ ] Stale/concurrent record and auto claim cannot both own a stage.
- [ ] Editor in-flight disabled; viewer cannot submit API; real active actor used, not invalid dev synthetic FK.
- [ ] Existing legacy URL/time/caption and precision preserved per01, unknown legacy comment clearly labeled.

## Tests/QC

Use isolated DB manual tests plus route body contract; race save vs lock (one409), duplicate manual call, failed insert rollback, reload proof. ReUI Stepper keyboard must not mark pending comment completed; inspect actual DOM status and API. Verify left queue filter retains partial work without restyling cards.

## Comments

- 2026-12-24: `lib/publication-manual.ts` dan `lib/publication-stages.ts`. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
