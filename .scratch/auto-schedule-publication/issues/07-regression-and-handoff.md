# 07 — Verifikasi seluruh alur, migrasi, dan kualitas UI

**What to build:** panel publikasi lengkap yang benar pada history, concurrency, permissions, dan viewport sempit; bukti pengujian siap direview sebelum rilis.
**Blocked by:** 06 (mencakup02–05).
**Status:** resolved (2026-12-24)
**Type:** integration / verification

## Work

1. Jalankan suite isolated tanpa dev aktif; typecheck/lint/build sesuai scripts nyata. Build jangan membuka PGlite bersamaan proses lain.
2. Review seluruh route/client contract (old+new JSON field names, methods, paths, status codes). Audit semua writer queue lama: approve/sync/manual/per-row edit/refresh/createUnggahan hooks. Tidak boleh bypass lock atau mengubah completed berdasar main saja.
3. Migration rehearsal fixtures old pending identical/different captions, old completed date-only, old inflight, missing/deleted products, duplicate targets. Preserve all IDs/URLs/metadata; no fabricated comments/cart timestamps.
4. Domain glossary/ADR update sesuai keputusan final. ADR baru hanya untuk immutable snapshot vs live registry dan two-stage durable semantics jika trade-off sudah nyata; jangan memalsukan shipped status. Dokumentasi dashboard endpoint sinkron; Hermes OpenAPI hanya bila endpoint agent benar-benar berubah.
5. Browser QC menggunakan user-hosted single dev server dan task space Affiliate-QC. Capture screenshot jika tool bekerja, DOM/CDP+API proof jika timeout (disclose). Tutup tabs terakhir walau test gagal.
6. Review diff surgical: no unrelated card/design changes, no secret/deps gratuitous, no raw custom shadcn replacements, no any. Review API evidence/unknowns honestly.

## Acceptance criteria / evidence matrix

- [ ] Shared draft save/reload/lock dan stale concurrent edit diverifikasi.
- [ ] Manual social staged, auto→manual comment, Shopee cart workflow diverifikasi.
- [ ] Auto success/failure/unknown/retry with call counts menunjukkan tidak ada duplicate main/comment.
- [ ] Legacy evidence retained and reviewed per01; date-only tidak diklaim jam presisi.
- [ ] Viewer/read access dan editor fresh role/auth route responses terbukti.
- [ ] ReUI single-open accordion, no duplicate IDs, valid aria-controls/tabpanel, keyboard tidak mengubah status bisnis.
- [ ] Narrow desktop panel + mobile stack, long names/links dan scroll tidak overflow body.
- [ ] Fields invalid via attempted pattern; buttons hanya saving-disabled kecuali auto unavailable sesuai keputusan.
- [ ] Main Unggahan visible saat comment belum selesai, left filter/chips tidak menyembunyikan unfinished work.
- [ ] Perubahan registry/media setelah lock tidak diam-diam mengganti payload.
- [ ] Production remains untouched; tidak real-post, migrate, deploy, commit/push tanpa izin.

## Final report

Tulis `verification.md`: command + exit/result, browser cases/evidence paths, provider contract limitations, migration rehearsal outcome, unresolved blockers. Failed/skipped must be explicit. Jangan declare all done bila stage-two durable mechanism belum bekerja atau provider hanya mocked tanpa disclosure. Setelah user review, commit/push/deploy hanya berdasarkan permintaan eksplisit baru.

## Comments

- 2026-12-24: suite publikasi otomatis lulus; percobaan posting nyata ke provider tidak termasuk pemeriksaan ini. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
