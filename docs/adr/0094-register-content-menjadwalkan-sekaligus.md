# ADR-0094: Register Content Menyimpan Sekaligus Menjadwalkan, dan Jalur Link per Platform

Tanggal: 2026-12-25
Status: diterima (mengubah [ADR-0080](0080-upload-tiktok-organik-review-kesiapan-dan-antrean-keranjang-tertunda.md) dan [ADR-0085](0085-indikator-matang-organik-batch-keranjang-tiktok-dan-komentar-otomatis-hp.md))

## Konteks

Add to Library hanya menyimpan Content; platform, caption kedua, dan jadwal diatur lagi di Workspace. Operator juga baru tahu akun mana yang belum punya keranjang setelah membuka halaman Account.

## Keputusan

1. **Satu langkah.** Dialog Register Content (Creator Space dan + New Content) memilih platform, caption, caption kedua, dan jam, lalu menyimpan dan memanggil `POST /api/auto-schedule/schedule-all` dengan `platforms`. Penjadwalan berjalan setelah Content tersimpan; bila ditolak, Content tetap ada dan dijadwalkan dari Workspace. Pilihan "Simpan tanpa jadwal" pada field Jadwal menyimpan saja.
2. **Jalur link ditentukan kesiapan keranjang akun** (`accounts.tiktok_cart_status`):

   | Platform | Keranjang aktif | Tanpa keranjang |
   |---|---|---|
   | TikTok | Organik dulu, keranjang menyusul | Organik saja |
   | Shopee | Keranjang saat upload | Tidak dijadwalkan |
   | Instagram | Caption saja; keranjang dipasang manual | Caption saja |
   | Facebook | Link di komentar; keranjang dipasang manual | Link di komentar |
   | Threads | Link di caption kedua | Link di caption kedua |

3. **TikTok selalu organik**, juga pada akun Siap Keranjang. Keranjang hanya lewat Antrean Pasang Keranjang.
4. **Instagram tidak mengirim komentar link**, karena link di komentar Instagram tidak bisa diklik.
5. **Cross-post mengikuti pengaturan akun**, bukan pilihan per Content: sakelarnya ada di aplikasi Instagram dan tidak disentuh HP. Platform yang ikut Instagram tidak dijadwalkan sendiri, supaya tidak terbit dua kali.
6. **Kalender Pilih Jadwal** (`GET /api/auto-schedule/account-calendar`) menampilkan jadwal semua Akun di HP yang sama, hasil tayang termasuk pencatatan manual, dan jam kosong terdekat. Server tetap memeriksa bentrok saat menyimpan.
7. Penjadwalan mensyaratkan Link Affiliate Shopee terdaftar untuk setiap produk; Link Produk Langsung tidak cukup.

## Konsekuensi

- Akun Shopee harus ditandai Siap Keranjang di Account sebelum bisa dicentang.
- Link pada hasil cross-post Facebook/Threads masih ditambahkan sendiri setelah tayang. Otomatisasinya perlu kalibrasi di HP nyata.
- Carousel tidak bisa lewat HP (ADR-0093), sehingga hanya Threads yang bisa dijadwalkan.
- Belum dicoba di HP nyata.
