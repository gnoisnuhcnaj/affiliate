# 03 — Aturan satu-brand khusus TikTok (brand-lock)

**What to build:** Ketika platform unggahan adalah TikTok, produk pertama yang dipilih mengunci brand: semua opsi produk dari brand lain menjadi disabled (tidak bisa diklik) di combobox hingga pilihan pertama dihapus. Platform lain (Shopee/Instagram/Facebook/Threads) bebas mencampur brand. Logika dieksekusi client-side lewat fungsi murni yang dites langsung.

**Blocked by:** 02 — relasi produk & combobox harus sudah ada.

**Status:** resolved (2026-08-30) — kode & test selesai, QC browser belum

- [ ] Fungsi murni brand-lock: platform tiktok + ada pilihan pertama → hanya brand sama yang selectable; platform lain → semuanya selectable
- [ ] Opsi brand lain tampak disabled (bukan hilang) di combobox saat lock aktif
- [ ] Menghapus produk pertama melepas lock
- [ ] Unit test deterministik: tiktok vs non-tiktok, urutan pilihan, pelepasan lock

## Comments

- Fungsi murninya bernama `selectableProductIds(products, platform, selectedIds)` di
  `lib/api-unggahan.ts` (bukan `brandLock`), dites di `tests/unggahan-brand-lock.test.ts`.
  Aturan hanya berlaku untuk platform `tiktok`; platform lain bebas mencampur brand.
