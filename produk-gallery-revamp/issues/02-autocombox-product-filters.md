# 02 — Komponen autocomplete + filter halaman Produk

Status: resolved

**What to build:** satu komponen combobox shadcn native (bahan command + popover, ditambahkan lewat CLI resmi) dengan perilaku konsisten: mengetik menyaring saran secara otomatis; opsi "+ Baru…" muncul otomatis saat tidak ada saran yang cocok, dan pilihan itu membuka input teks bebas untuk entri baru. Komponen dipakai nyata di dua tempat sekaligus: (a) halaman Produk mendapat filter pencarian teks + filter brand + filter PIC atas daftar produk; (b) dialog register produk mengganti dropdown brand dan PIC lama dengan autocomplete yang sama.

**Blocked by:** None — can start immediately

- [x] Komponen autocomplete dibuat dari komponen shadcn native (command + popover), bukan rakitan custom
- [x] Ketik menyaring saran; "+ Baru…" muncul hanya saat tak ada yang cocok
- [x] Filter pencarian, brand, dan PIC di halaman Produk berfungsi (pola filter Gallery sebagai preseden)
- [x] Dialog register produk memakai autocomplete untuk brand dan PIC; memilih brand yang sudah ada mencegah duplikasi salah ketik
- [x] Perilaku diverifikasi manual di dev server + lint/build hijau
