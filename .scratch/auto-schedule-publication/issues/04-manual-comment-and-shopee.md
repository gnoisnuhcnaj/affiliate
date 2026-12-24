# 04 — Selesaikan komentar manual dan publikasi Shopee dengan keranjang

**What to build:** setelah main berhasil, komentar dapat dicatat terpisah; Shopee selesai melalui form main+konfirmasi keranjang, tanpa komentar.
**Blocked by:** 03.
**Status:** resolved (2026-12-24)

## Vertical slice

Kind-specific validation + transactional persistence → manual union API → dialog mode + stepper + parent refresh → tests/QC.

## Steps / TDD

1. RED main-before-comment rule, comment permalink/query retention, time ordering, no extra Unggahan, Shopee mandatory cart and rejected comment stage.
2. Extend existing manual endpoint by explicit discriminated stage/platform; do not infer stage from which URL fields happen to exist.
3. Comment result updates same queue only. Pending/main-missing409; progress/unknown cannot be manually overwritten. Completed correction preserves snapshot and validates dependent dates/parent.
4. Shopee main+cart confirmation atomic in one save, checkbox reflects all locked products. Cart confirmation records attestation timestamp, not fictional platform cart timestamp/URL.
5. Dialog selected action preselects next applicable stage. Threads/FB allow main save first then comment later; Shopee shows only main URL/time + checkbox.
6. Stepper derives Shopee cart→main and social main→comment, shows actual results and reasons, single mounted stepper with correct accessible IDs.

## Acceptance criteria

- [ ] Main manual saved yesterday, comment today: independent URL/time, entire queue completed only after comment valid.
- [ ] Main auto/comment manual after definitive failure supported by same service without main repost.
- [ ] FB comment query ID survives validation/normalization; main link pasted as comment is rejected where recognizable.
- [ ] Wrong platform, future or before-main time yields FieldError and no writes.
- [ ] Repeat/correction of comment creates zero extra Unggahan; main result unchanged.
- [ ] Shopee unchecked cart submit shows field error, not permanently disabled submit.
- [ ] Shopee confirmed+valid main commits both stages, no comment field or URL required.
- [ ] Shopee auto remains red disabled “Integrasi device Shopee belum tersedia”; no request to Postnify.
- [ ] Shared lock applied on first Shopee/manual under approved01 prerequisite, cannot freeze incomplete snapshot unnoticed.
- [ ] Direct API forged caption/link snapshot/cart on wrong platform rejected; role checked fresh.

## Tests/QC

Service union cases, each platform date/URL fixtures, no duplicate Unggahan counts; browser staged manual flow with API readback, checkbox validation, result link opens safe rel, accordion narrow width. Close Affiliate-QC tabs. No network test posting.

## Comments

- 2026-12-24: komentar manual serta keranjang Shopee sebagai prasyarat (ADR-0026). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
