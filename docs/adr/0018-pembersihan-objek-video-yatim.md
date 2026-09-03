# Pembersihan objek video yatim (discard, bukan pindah sampah ke DB)

Tanggal: 2026-09-03
Status: diterima

## Konteks

Video reel (maks 500MB) tidak bisa dikirim dalam satu request seperti foto: batas ukuran body
Next membuatnya mustahil. Karena itu alur unggahnya adalah multipart presigned langsung
browser→bucket:

```
POST /api/videos/initiate  → PUT parts ke bucket → POST /api/videos/complete → kunci
POST /api/contents          → hanya mengirim KUNCI, bukan filenya
```

Akibatnya ada jendela berbahaya. Begitu `complete` berhasil, objek video itu **nyata dan
ditagihkan** di bucket — tetapi belum ada satu baris pun di DB yang menyebutnya. Baris baru
muncul kalau `POST /api/contents` berhasil. Kalau request itu gagal, atau operator menutup tab,
objeknya tertinggal: tertagih dan tak terjangkau dari UI, karena tidak ada baris yang
menautkannya.

Komentar di `app/api/videos/initiate/route.ts` sudah menyebutkan ini sejak awal: *"the storage
key is only persisted once POST /api/contents succeeds"* — yang benar untuk DB, tetapi tidak
menyelesaikan objek yang sudah terlanjur ada.

Perhatikan bahwa kegagalan di **tengah** unggah sudah aman: `catch` di
`components/video-upload-client.tsx` memanggil `/api/videos/abort`, yang menjalankan
`AbortMultipartUpload` dan membuang bagian yang sudah naik. Celahnya hanya pada unggahan yang
**selesai**.

## Keputusan

Bersihkan objek yang sudah tersegel pada setiap jalur keluar yang tidak berhasil menyimpan
barisnya. Bukan dengan mengubah urutan menjadi "simpan dulu, unggah kemudian".

Alasan menolak "simpan dulu, unggah kemudian" (opsi yang sempat dipertimbangkan): urutan itu
memang menjamin tidak ada objek di bucket sebelum tombol Simpan, tetapi menukar sampahnya — yang
muncul sekarang adalah **baris Content tanpa video**, yang tidak boleh dihapus sembarangan
karena DELETE content ikut menghapus objek storage (`cascade`) dan ditolak bila masih dirujuk
unggahan (`RESTRICT`). Menurut kami itu memindahkan masalah, bukan menyelesaikannya.

Alasan urutan saat ini bisa dipertahankan: validasi field (`missingRequired`) berjalan SEBELUM
unggahan dimulai, jadi kasus "lupa isi field" tidak pernah menyentuh bucket. Yang tersisa hanyalah
kegagalan setelah unggahan selesai, dan itu yang ditangani di sini.

## Implementasi

1. **`DELETE /api/videos/discard`** (baru) — menghapus satu objek video yang sudah tersegel.
   Berpasangan dengan `abort`: abort membatalkan unggahan *dalam proses*, discard menghapus objek
   yang *sudah selesai*. Pengamanan: `requireRole('editor')` (tidak pernah anonim), dan
   `safeVideoKey` (tanpa pemisah path, hanya ekstensi `.mp4/.webm/.mov`), sehingga kunci
   berbahaya tidak bisa dipakai untuk menjangkau objek lain di bucket.

2. **`discardUploadedVideos(keys)`** di `components/video-upload-client.tsx` — pembungkus
   best-effort. Sengaja menelan kegagalan: pembersihan tidak boleh menutupi error aslinya yang
   sedang ditampilkan ke operator.

3. **`gallery-upload-sheet.tsx`** — `stagedVideos` sebagai buku besar, dideklarasikan di LUAR
   `try` supaya `catch` bisa menjangkaunya. Dipanggil di dua tempat: saat `!res.ok`, dan di
   `catch` (mencakup kegagalan staging, fetch, atau jaringan putus di tengah POST).

## Konsekuensi

- Objek video yatim kini dibuang otomatis pada kegagalan `POST /api/contents`.
- **Yang belum tertangani**: operator menutup tab/perambangan setelah unggahan selesai. Tidak ada
  pemicu sisi klien saat itu. Bila kelak diperlukan, tambahkan jurnal kunci yang diunggah +
  pembersih berkala (catatan: cron belum terpasang di mesin ini — lihat
  `docs/deploy-openship.md`). Opsi ini sengaja ditunda karena menambah satu hal lagi untuk
  dirawat, sementara kasusnya lebih jarang daripada kegagalan request.
- Foto tidak terdampak: seluruhnya sudah aman sejak awal, karena butirnya dikirim bersama
  `FormData` dan server memvalidasi semuanya sebelum mengunggah satu pun, sehingga tidak pernah
  ada objek yatim.
