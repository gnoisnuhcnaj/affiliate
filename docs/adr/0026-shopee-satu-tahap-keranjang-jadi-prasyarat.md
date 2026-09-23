# Shopee satu tahap; Keranjang Produk jadi prasyarat, bukan langkah kedua

Tanggal: 2026-09-15
Status: diterima

## Konteks

Semantik dua tahap (disepakati 2026-09-10) memodelkan setiap platform tujuan
sebagai sepasang langkah. Threads dan Facebook memakai `main` lalu `comment`.
Shopee — yang tidak punya komentar sendiri — diberi `cart` sebagai langkah
keduanya, dengan alasan "langkah uangnya adalah keranjang".

Panel kanan `/auto-schedule` menampilkan pasangan itu sebagai Stepper dua
langkah. Di sanalah masalahnya terlihat: **langkah `cart` tidak pernah bisa
diambil sendiri.** `recordManualStage` menutup keranjang Shopee di dalam
pencatatan Postingan Utama yang sama (`lib/publication-manual.ts`) — tidak ada
tombol, dialog, atau URL yang membuat staf bisa menyelesaikan langkah keranjang
tanpa sekaligus menyelesaikan postingannya. Stepper dua langkah karena itu
menjanjikan tindakan kedua yang tidak pernah ada, dan baris Shopee yang sudah
selesai tetap bisa terbaca "belum selesai" kalau keranjangnya tidak ikut tertutup.

## Keputusan

**Shopee adalah target SATU tahap.** `stagesForPlatform('shopee')` mengembalikan
`['main']`. Keranjang Produk tetap ada sebagai konsep domain — ia
**prasyarat** milik Postingan Utama, bukan tahap tersendiri:

- Gerbangnya tetap ditegakkan: Postingan Utama Shopee tetap ditolak bila
  `cartConfirmed !== true`. Staf tetap mencentang konfirmasi keranjang di dialog
  Lapor Manual; yang hilang hanyalah langkah Stepper-nya, bukan syaratnya.
- Atestasinya tetap tersimpan: `autoScheduleStages.cartConfirmed` kini diisi pada
  baris `main`, tempat keputusan itu sebenarnya diambil.
- Baris Shopee lama yang masih menyimpan baris `cart` di database tetap ditutup
  oleh pencatatan Postingan Utama, seperti sebelumnya. Baris semacam itu juga
  disaring keluar dari `overallLabel`, sehingga warisan ini tidak bisa menahan
  sebuah baris tetap terbuka selamanya.

## Konsekuensi

- `overallLabel` tidak lagi menerima parameter `platform`: tahap mana yang
  berlaku sudah diputuskan saat tahap itu dibuat, jadi label yang menurunkannya
  ulang dari platform hanya bisa berselisih dengan baris yang digambarkannya.
- `STAGE_KINDS` **tetap** memuat `'cart'` walau tidak ada platform yang
  menghasilkannya lagi. Tipe ini dipakai untuk MEMBACA baris lama; menghapusnya
  akan membuat baris warisan tidak bisa dibaca sama sekali. UI menyaringnya lewat
  daftar langkahnya sendiri, bukan lewat tipe.
- Tombol aksi tiap langkah tidak seragam, dan memang tidak boleh seragam:
  `Auto Post` hanya muncul di langkah `main`, karena mesin posting tidak punya
  endpoint komentar. Menampilkannya di langkah komentar akan menawarkan
  panggilan yang tidak bisa dilakukan server.
  **Koreksi 2026-09-23:** Postnify ternyata PUNYA endpoint komentar
  (`POST /posts/{id}/comments`, terlihat di spec OpenAPI mereka di
  `/api/docs-json`), tetapi ia ada di surface session-login — API key kita
  hanya di-resolve di `/public/v1/*` (semua varian header diprobe: 401).
  Karena itu, atas permintaan 2026-09-23, item `Auto` kini MUNCUL di langkah
  komentar juga, tetapi selalu disabled dengan badge "Not connected";
  aktivasi penuh dijadikan PR terpisah yang menukar API key dengan kredensial
  login Postnify. Pernyataan "tidak punya endpoint komentar" di atas dibaca
  sebagai "tidak punya endpoint komentar yang bisa dijangkau dengan yang kita
  pegang".

## Alternatif yang ditolak

- **Menghapus baris `cart` lama lewat migrasi.** Baris itu bukti historis; sebuah
  migrasi yang menghapusnya akan menulis ulang catatan tentang apa yang dulu
  diyakini sistem, dan risiko kehilangan data tidak sebanding dengan manfaat
  kosmetik.
- **Membiarkan `cart` sebagai langkah tapi menonaktifkannya di UI.** Stepper yang
  memuat langkah mati permanen tetap menjanjikan pekerjaan yang tidak ada; lebih
  jujur tidak menampilkannya.
