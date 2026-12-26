# 02 — Siapkan caption dan komentar bersama sebelum publikasi

**What to build:** memilih Content menampilkan tepat satu caption dan komentar bersama, mandatory links seluruh produk, save/reload aman, dengan shell accordion asli ReUI.
**Blocked by:** 01 — policy affiliate + legacy snapshot harus resolved.
**Status:** resolved (2026-12-24)

## Vertical slice

Additive shared-draft persistence → server resolver dan save API → panel kanan editors → browser/readback. Install contoh accordion/stepper sesuai reference, dry-run dahulu; primitive stepper dapat dipakai tiket berikut, jangan membuat dummy sukses. Pertahankan pane kiri, selection, resizable layout, source TikTok/backlog.

## Steps / TDD

1. RED service tests: one draft per Content, no auto caption link, product order, no direct fallback, missing product reported, stale revision rejected, locked save rejected. Fixture legacy conflicting captions sesuai hasil01.
2. Generate/review additive migration; seed fixture isolated test DB, bukan data/pg live. Preserve old queue columns/results. Shared draft tidak dibentuk dengan overwrite per-row edits.
3. Implement resolver dari Content current relations + approved commerce affiliate links, compose comment server-side. Delimiter proposal newline blank sebelum daftar `Nama produk: URL`; immutable only after start.
4. Add shared save route + GET payload extension; test exact client/server keys, auth/roles, 404/409 and unsupported fields. Jangan simpan trusted link dari browser.
5. Wire Field-based caption/comment editors, separate readonly link list and composed preview, save status/error, single-open Accordion. Viewers read-only. Pending save must be visible; no editor per platform.
6. Remove per-row caption editing only from this panel when shared mode ready; preserve unrelated template and history.

## Acceptance criteria

- [ ] Dua platform dengan satu Content menampilkan satu shared editor, bukan salinan per-row.
- [ ] Save lalu reload/API readback mempertahankan teks, product links bukan bagian textarea editable.
- [ ] Produk ditambah/diubah sebelum lock diperbarui tanpa mengganti teks edit; missing link menampilkan produk spesifik.
- [ ] Caption template Hermes tidak diubah; `{link}` otomatis hanya tidak dipakai untuk draft Auto Schedule baru.
- [ ] Konflik legacy tidak dipilih sembarang atau dihapus; explicit review sesuai01.
- [ ] 400 validation fields, 409 stale/locked punya pesan dan retry/refetch yang tidak kehilangan draft tanpa peringatan.
- [ ] ReUI native Accordion single-open dengan keyboard; no nested button/card chrome, no horizontal overflow.
- [ ] API menerima mutation hanya editor/admin; disabled UI bukan satu-satunya gate.
- [ ] Tidak ada auto dispatch lama yang bisa melewati shared lock setelah UI shared diaktifkan: sampai orchestration baru selesai, fail closed pada jalur legacy untuk Content baru.

## Tests/QC

Queue build + persistence regression, shared service/route contract tests, browser caption edit→switch target→reload, narrow width dan mobile, readonly viewer. Jangan jalankan tests saat dev PGlite hidup. Tutup Affiliate-QC setelah selesai. Pastikan direct calls old PATCH per-row tidak bypass lock/ubah shared caption.

## Stop boundary

Selesai tiket ini belum berarti auto posting siap. Tombol harus jujur unavailable selama backend two-stage belum siap, bukan memanggil old text-only dispatch.

## Comments

- 2026-12-24: draft bersama di `lib/publication-draft.ts` (ADR-0027). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
