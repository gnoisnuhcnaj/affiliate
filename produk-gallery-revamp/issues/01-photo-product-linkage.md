# 01 — Kaitan foto ↔ produk (model data, API, tes)

Status: resolved

**What to build:** foto Gallery bisa dikaitkan ke produk di registry secara nyata. Skema mendapat migration aditif: kolom kaitan produk (nullable) dan dua kolom link baru (Shopee & TikTok) pada foto; kolom link lama tetap ada sebagai fallback — tanpa backfill, tanpa penghapusan. Endpoint upload dan edit foto menerima kaitan produk: saat foto dibuat atau dikaitkan, kedua link disalin dari produk sebagai snapshot; mengaitkan ulang memperbarui salinan. Pembaca link memakai link Shopee baru dengan fallback ke kolom lama, sehingga foto lama dan foto tanpa kaitan tetap berfungsi. Perilaku kaitan, salinan link, dan fallback teruji otomatis di seam skema.

**Blocked by:** None — can start immediately

- [x] Migration baru murni aditif dan `drizzle-kit check` tetap lolos
- [x] Foto dapat dibuat dengan kaitan produk; kedua link tersalin dari produk
- [x] Mengaitkan foto ke produk lain memperbarui salinan kedua link
- [x] Foto tanpa kaitan tetap berfungsi penuh (fallback ke link lama)
- [x] Tes skema baru hijau (PGlite in-memory + migration asli)
