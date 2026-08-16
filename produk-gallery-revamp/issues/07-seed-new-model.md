# 07 — Seed demo mengikuti model data baru

Status: ready-for-agent

**What to build:** skrip seed demo menghasilkan data dummy yang konsisten dengan model baru: foto-foto dummy dikaitkan ke produk dummy yang sudah ada dengan kedua link terisi sebagai snapshot, foto tanpa kaitan tetap ada sebagai contoh fallback, dan koleksi dummy berisi cukup foto untuk mendemonstrasikan kolase 9 sel (termasuk kasus blur "+N"). Semua halaman — Overview, Gallery, Produk, Koleksi, Hunting, Tracker, Akun — menampilkan data yang merepresentasikan sistem sesungguhnya. Seed tetap idempoten dan bekerja untuk target lokal maupun produksi.

**Blocked by:** 01, 02, 03, 04, 05, 06 (semua tiket fitur)

- [ ] Foto dummy terkait produk; kedua link terisi; minimal satu foto tanpa kaitan sebagai contoh fallback
- [ ] Minimal satu koleksi dengan 10+ foto sehingga kolase menampilkan blur "+N"
- [ ] Halaman Produk menampilkan produk dummy dan filter berfungsi atasnya
- [ ] Re-run seed tidak menduplikasi apa pun
- [ ] Ringkasan akhir seed mencerminkan seluruh entitas model baru
