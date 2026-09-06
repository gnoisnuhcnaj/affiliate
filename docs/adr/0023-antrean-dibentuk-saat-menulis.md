# Antrean Auto Schedule dibentuk saat menulis, bukan saat membaca

Tanggal: 2026-09-06
Status: diterima
Menggantikan: aturan yang tertulis di komentar `app/api/auto-schedule/refresh/route.ts`
bukan ADR-0021 — ADR itu justru membiarkan pertanyaan ini terbuka

## Konteks

Sejak tiket 05, baris antrean hanya lahir lewat satu tombol: "Bangun Ulang Antrean" yang
memanggil `POST /api/auto-schedule/refresh`. Route itu memuat komentar yang menyatakan
pilihan ini sebagai keputusan sengaja:

> Deliberately NOT called implicitly on every page load. Reading a page should not create
> rows; this is an explicit action so the queue's contents are always attributable to
> someone doing something.

Akibatnya, halaman `/auto-schedule` menampilkan antrean kosong untuk Content yang
seharusnya sudah memenuhi syarat, sampai seseorang ingat menekan tombol itu. Antrean
Auto Schedule kehilangan fungsinya sebagai jawaban atas "Content mana yang belum disalin?".

Premis yang mendasari aturan lama kini sudah tidak berlaku. ADR-0022 mencatat keadaan
hari ini: staf mengunggah ke TikTok lebih dulu, lalu mendaftarkan Content — jadi **pada
saat Content dibuat, link TikTok sudah tersedia**. Terbukti di kode:
`app/api/contents/route.ts` menolak Content tanpa link TikTok dengan 400 (baris 283-287)
dan membuat Unggahan TikTok **dalam transaksi yang sama** (baris 201-208). Artinya syarat
`buildQueue` — `existingPlatforms.includes('tiktok')` — selalu terpenuhi sejak Content
lahir, dan tidak ada lagi alasan menunda pembentukan baris.

Yang penting dicatat: **ADR-0021 tidak pernah menetapkan aturan ini.** Satu-satunya
kalimatnya tentang siapa yang menjalankan apa (baris 89-91) menyebut "pemeriksaan saat
halaman dibuka" sebagai opsi yang masih hidup. Jadi keputusan ini **melengkapi**
ADR-0021, bukan membatalkannya.

## Keputusan

Baris antrean dibentuk **saat data yang membuatnya lahir ditulis**, bukan saat halaman
dibaca. Tombol "Bangun Ulang Antrean" dihapus.

Titik penyisipannya adalah tiga pemanggilan `createUnggahan` yang relevan:

- `app/api/contents/route.ts` — pembuatan Content (Unggahan TikTok ikut lahir)
- `app/api/unggahan/route.ts` — pembuatan Unggahan untuk platform apa pun
- `app/api/auto-schedule/backfill-tiktok/route.ts` — pengisian backlog TikTok

Ketiganya sudah dijaga `requireRole('editor')`. Ini yang membuat keputusan ini aman:
batas izin tidak berubah. Alternatifnya — membentuk antrean di dalam `GET` — akan
membuat `viewer`, yang hari ini hanya boleh membaca (`requireAuth`), ikut menulis baris.

## Yang dipertahankan

- **`upsertQueueRows` tetap bersifat tambah-saja.** Baris yang sudah ada tidak
  disentuh, sehingga caption yang diedit manusia atau status yang sudah maju tidak
  pernah tertimpa (dijaga test `tests/api-auto-schedule.test.ts:57`). Inilah yang
  membuat pembentukan otomatis aman dijalankan berulang kali.
- **Definisi `completed` tidak diubah.** Ia tetap berarti "mesin mengonfirmasi tayang
  dan URL tersedia", sesuai `CONTEXT.md`. Tidak ada status baru, dan `completed`
  tanpa URL tetap tidak bisa lahir: satu-satunya penulisnya, `recordCompletion`,
  selalu mengisi `publishedUrl`.
- **`ACTIVE_STATUSES` tidak diubah**, jadi aturan "Content tidak bisa dihapus selama
  masih ada baris aktif" tetap berlaku persis seperti sekarang.

## Batasan yang diterima

Dua celah lama **tidak** ditambal oleh ADR ini. Keduanya sudah ada sebelum keputusan
ini, dan sengaja tidak diperbaiki sekarang agar perubahan ini tetap kecil:

1. **Menghapus Unggahan TikTok tidak menarik kembali baris antreannya.**
   `deleteQueueRowsForContent` hanya dipanggil dari `deleteLibraryItem`, sehingga baris
   bisa bertahan walau sumbernya sudah hilang.
2. **Content lama tetap butuh pengisian backlog.** Content yang dibuat sebelum link
   TikTok diwajibkan tidak punya Unggahan TikTok, dan karena itu tak pernah masuk
   antrean — itulah sebabnya kotak backlog dan `backfillTiktokPublication` ada.

Satu skenario juga **sengaja tidak ditangani**: unggahan yang muncul di platform tujuan
setelah baris antrean terbentuk, tanpa melalui Auto Schedule. Dari pengoperasian nyata,
staf tidak pernah mengunggah lewat `/uploaded` untuk pekerjaan ini — jadi kita tidak
menulis kode untuk keadaan yang tidak ada. Kalau kelak itu terjadi, barisnya akan tetap
tampil sebagai pekerjaan yang belum selesai; itu kelihatan, bukan silently salah.

## Konsekuensi

- `POST /api/auto-schedule/refresh` tetap ada, tetapi tidak lagi dipanggil halaman. Ia
  menjadi jaring pengaman yang bisa dipanggil tangan (mis. setelah Akun baru
  ditambahkan), bukan bagian alur kerja.
- `buildAllCandidates` — yang berbiaya O(Content × beberapa query) — tidak dipanggil
  pada setiap buka halaman. Biaya pembacaan halaman tidak berubah.
- Antrean bisa berisi baris untuk Akun yang belum terhubung ke mesin. Itu bukan
  kegagalan: `approveRows` menolaknya dengan alasan yang jelas
  ("Akun belum terhubung ke mesin posting").
