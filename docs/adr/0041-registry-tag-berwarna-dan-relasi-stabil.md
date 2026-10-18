# Registry Tag berwarna dan relasi stabil

Tanggal: 2026-10-13
Status: diterima

## Context

User ingin Tag didaftarkan sebelum dipilih pada Content, admin-only management dan view semua pengguna. Tag existing masih dummy; user menyetujui mulai registry fresh. String bebas tidak bisa menjaga rename/color konsisten di Content dan Unggahan.

## Keputusan

- tag_registry memakai ID stable, normalized unique name, semantic color palette, revision dan archivedAt. content_tags menyimpan relasi Content/tag berurutan.
- Registry dapat dibaca pengguna dashboard terautentikasi; mutasi admin fresh-role. Pemilihan di Content tetap editor, tetapi server menolak ID tidak terdaftar atau Tag archived untuk relasi baru. Tidak ada create/free typing melalui picker.
- Rename/warna mengubah display live, bukan snapshot relasi. Tag archived tetap boleh retained/dilepas pada Content existing. Tidak hard-delete.
- Migration0045 additive, tidak backfill dummy strings atau menghapus kolom JSON lama. UI/readback registered Tags berasal relasi baru; legacy JSON disimpan untuk recovery tetapi bukan opsi baru. Tidak menghapus Content/media/production data.
- Warna terbatas token Badge existing agar light/dark konsisten dan label teks selalu terlihat. Tidak arbitrary CSS/hex.

## Trade-off

Relasi stable memerlukan tabel/join tetapi rename/color tidak perlu update semua snapshot label. Mulai fresh menyembunyikan Tag dummy yang lama tanpa physical deletion; data lama tetap tersedia jika perlu audit. Palet fixed sederhana tetapi tidak semua warna bebas tersedia.

## Rollout dan verification

Backup sebelum migration production; auto-migration saat startup, restart graceful untuk lokal. Jika produksi ternyata mempunyai Tag nyata, tinjau sebelum rollout fresh dan rencanakan import terpisah—jangan menghapusnya. Test service rename/archive/dedupe/unknown IDs dan route role, upload/edit contract tagIds, browserQC wajib sebelum selesai.
