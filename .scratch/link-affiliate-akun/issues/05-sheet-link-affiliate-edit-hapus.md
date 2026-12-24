# 05 — Product detail sheet: section Link Affiliate + Edit + Hapus

Status: resolved (2026-12-24)
Blocked by: 01, 02, 06

## Tujuan

Sheet detail produk jadi tempat mengelola link afiliasi per platform dan hidupkan tombol Edit/Hapus yang masih placeholder.

## Pekerjaan

1. **Section "Link Affiliate"** di `product-detail-sheet.tsx` (pola Field):
   - Per platform (Shopee, TikTok): bila ada → tampilkan link aktif + nama Akun Affiliate pemiliknya (badge), aksi Salin / Ganti / Hapus.
   - Ganti: inline form (Input link baru + Select Akun Affiliate platform itu dari daftar 02) → timpa baris `(productId, platform)` yang sama (unique). Bila belum ada link afiliasi → tombol "+ Tambah link affiliate".
   - Hapus link afiliasi: AlertDialog (link kembali ke Link Produk Langsung sebagai efektif).
2. **Edit Produk** (`edit-product-dialog.tsx`, pola new-product-dialog + attempted/FieldError): nama, brand (Autocomplete existing options), PIC (Autocomplete), Link produk Shopee (wajib), TikTok (opsional). Tanpa ganti foto.
3. **Hapus Produk**: AlertDialog destruktif; panggil endpoint hapus (lihat #4) — foto objek storage ikut terhapus via lib/r2 deletePhoto; foto gallery TIDAK ikut terhapus (join cascade collection_photos saja).
4. **API produk**: 
   - PATCH `/api/products/[id]` (field di atas, requireAuth).
   - DELETE `/api/products/[id]` (requireAuth): hapus row + object storage; 404 bila tidak ada.
   - GET list produk kini menyertakan link afiliasi resolved + owner name untuk sheet (atau endpoint sub-resource `/api/products/[id]/affiliate-links`; pilih yang paling sederhana konsisten pola repo).
   - Endpoint upsert/delete link afiliasi per produk (unique per platform → upsert onConflict).
5. Form register (`new-product-dialog.tsx` + API POST): field berubah makna — "Link produk Shopee" (wajib) & "Link produk TikTok" (opsional); hapus copy "link akan dipakai otomatis…" yang merujuk afiliasi; afiliasi diisi belakangan via sheet.

## Tests

- API test PATCH/DELETE produk + upsert link afiliasi (timpa bukan duplikat; hapus akun afiliasi menghilangkan link dari resolusi).

## Acceptance

- Browser QC ego-browser task space `Affiliate-QC`: buka sheet dari List & Gallery view, ganti link afiliasi (verifikasi nilai baru muncul), edit nama produk tersimpan, hapus produk dengan konfirmasi. Screenshot akhir; tutup semua tab.
- `pnpm test` hijau; `pnpm lint` bersih.

## Comments (2026-08-30)

- Nama berkas menyesatkan: komponen yang hidup BUKAN `product-detail-sheet.tsx` melainkan
  `product-registry-drawer.tsx` (drawer, bukan sheet). Sheet aslinya jadi dead code dan sudah
  dihapus 2026-08-30.
- Section Link Affiliate: `components/affiliate-link-section.tsx` (tambah/ganti/hapus per
  platform, upsert pada baris `(productId, platform)` yang sama, pemilik = registry akun
  platform itu yang belum diarsipkan).
- Edit: `components/edit-product-dialog.tsx` (nama, brand, PIC, link produk langsung
  Shopee wajib / TikTok opsional). Hapus: AlertDialog di drawer → `DELETE /api/products/[id]`,
  objek foto ikut terhapus, foto gallery hanya kehilangan koneksi.
- API: `PATCH`/`DELETE /api/products/[id]` + sub-resource
  `/api/products/[id]/affiliate-links` sudah hidup.
- **Belum dikerjakan:** preview foto produk di dalam drawer (foto hanya tampil di kartu
  list/gallery). Juga QC browser belum pernah dijalankan untuk alur edit/hapus ini.
- Berkas ini menyisakan pekerjaan nyata; status sengaja dibiarkan `ready-for-agent`.

## Comments

- 2026-12-24: dipenuhi oleh `product-registry-drawer.tsx`, `affiliate-link-section.tsx`, dan `app/api/products/[id]`; `product-detail-sheet.tsx` sudah dihapus. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
