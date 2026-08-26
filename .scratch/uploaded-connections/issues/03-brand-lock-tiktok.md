# 03 — Aturan satu-brand khusus TikTok (brand-lock)

**What to build:** Ketika platform unggahan adalah TikTok, produk pertama yang dipilih mengunci brand: semua opsi produk dari brand lain menjadi disabled (tidak bisa diklik) di combobox hingga pilihan pertama dihapus. Platform lain (Shopee/Instagram/Facebook/Threads) bebas mencampur brand. Logika dieksekusi client-side lewat fungsi murni yang dites langsung.

**Blocked by:** 02 — relasi produk & combobox harus sudah ada.

**Status:** ready-for-agent

- [ ] Fungsi murni brand-lock: platform tiktok + ada pilihan pertama → hanya brand sama yang selectable; platform lain → semuanya selectable
- [ ] Opsi brand lain tampak disabled (bukan hilang) di combobox saat lock aktif
- [ ] Menghapus produk pertama melepas lock
- [ ] Unit test deterministik: tiktok vs non-tiktok, urutan pilihan, pelepasan lock
