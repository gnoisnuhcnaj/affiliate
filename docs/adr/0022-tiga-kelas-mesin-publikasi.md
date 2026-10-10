# Tiga kelas mesin publikasi, dan arah Auto Schedule berikutnya

Tanggal: 2026-09-04
Status: diterima — **rencana, bukan perubahan yang langsung dikerjakan**
Menggantikan: sebagian [ADR-0021](0021-postnify-sebagai-mesin-auto-schedule.md) — yang
menetapkan Postnify sebagai mesin, tetapi tanpa membedakan kemampuannya per platform

## Pembaruan status (2026-10-09)

Dokumen ini merekam keputusan pada 2026-09-04. Urutan TikTok lebih dulu di bawah sudah digantikan: Content dibuat sebelum pencatatan Unggahan (ADR-0032), dan platform tujuan kini mengikuti Akun Konten tanpa prasyarat Unggahan TikTok. Quick Report dihapus oleh [ADR-0033](0033-quick-report-dipercrumbs.md); pencatatan manual dilakukan dari panel Workspace. Istilah domain saat ini adalah **Automate Tools** (ADR-0035), sementara "mesin" di bawah adalah kosakata historis.

## Konteks

ADR-0021 memilih Postnify sebagai mesin Auto Schedule, dan itu sudah terbukti bekerja:
dua unggahan benar-benar tayang ke Threads lewat API, lengkap dengan URL publiknya.

Namun Postnify tidak bisa menangani semua platform. Dua halangan ditemukan dari percobaan
langsung, bukan dari dugaan:

- **TikTok** — unggahan wajib menyertakan **keranjang** dan **musik** yang dipilih saat
  proses upload. API tidak bisa melakukan keduanya. Alat lain sudah dicoba dan juga tidak
  bisa. Satu-satunya jalan adalah browser yang login ke situs TikTok.
- **Shopee** — hanya bisa mengunggah lewat aplikasi **HP**. Rencananya memakai satu HP
  Android (~ Rp 500.000) yang dikendalikan: untuk upload, ganti akun, dan menambahkan
  keranjang langsung di perangkat itu.

Karena keranjang dan musik harus ditentukan **saat upload**, staf sudah perlu menentukan
produk apa saja yang dipasarkan pada saat itu juga. Produknya tersedia: sudah terdaftar di
`/brand-product` lengkap dengan Link Affiliate dan Link Produk Langsung, jadi tinggal
dipilih.

## Keadaan SEKARANG (yang berlaku hari ini)

**Staf mengunggah ke TikTok secara manual lebih dulu, baru mendaftarkan Content ke
dashboard.** Jadi pada saat Content dibuat, link unggahan TikTok **sudah tersedia**.

Karena itu, aturan berikut tetap berlaku dan tidak diubah oleh ADR ini:

- ~~Akun TikTok dan link TikTok **wajib** saat membuat Content (tiket 05).~~
  **Digantikan ADR-0032 (2026-09-25):** keduanya dihapus dari form upload dan
  dicatat belakangan dari baris TikTok di panel Workspace, lewat
  `POST /api/auto-schedule/backfill-tiktok`. Catatan: Quick Report yang masih
  hidup di `/content` menulis lewat `POST /api/unggahan`, **bukan**
  `POST /api/contents`, jadi jalur optional di `POST /api/contents` kini tidak
  punya klien yang mengirimnya (kecuali seed). `validateTiktokPublication`
  dipindah ke route backfill.
- Unggahan TikTok dibuat dalam transaksi yang sama dengan Content — **hanya bila
  request `/api/contents` itu membawa pasangan tersebut** (ADR-0032).
- `validateTiktokPublication` memeriksa host link.

## Keputusan: tiga kelas mesin

**Platform dibagi ke tiga kelas mesin, dan perbedaan ini adalah fakta domain — bukan
detail implementasi.**

| Kelas | Platform | Cara kerja |
|---|---|---|
| API | Threads, Facebook | dipanggil lewat REST; status dan URL dibaca balik |
| Browser | TikTok | automation di browser yang login; keranjang & musik dipilih saat proses |
| Perangkat | Shopee | HP Android yang dikendalikan; upload, ganti akun, keranjang di perangkat |

**Antrean Auto Schedule tidak boleh mengasumsikan satu mesin.** Pemilihan mesin
berdasarkan platform, bukan berlaku seragam. ADR-0021 tetap benar untuk kelas API; ADR ini
meluaskannya, bukan menggantikannya.

**Satu seam, banyak implementasi.** Antarmuka klien yang di-inject (kirim post, baca status)
tetap dipakai. Menambah kelas mesin berarti menambah implementasi, bukan mengubah halaman,
schema, atau aturan antrean. Ini alasan seam itu dibentuk sejak awal, dan alasan ADR ini
ditulis **sebelum** mesin kedua dan ketiga ada.

## Mengantisipasi perubahan urutan

Kelak, kalau upload TikTok dilakukan mesin, urutannya kemungkinan **berbalik**:

```
sekarang:  upload manual → daftarkan Content (link sudah ada)
nanti:     daftarkan Content → mesin upload → link terisi sendiri
```

Pada keadaan "nanti", mewajibkan link saat membuat Content menjadi keliru — staf diminta
memberikan sesuatu yang belum bisa mereka berikan. Saat itu tiba, yang perlu berubah:

1. `validateTiktokPublication` menerima pasangan kosong (upload belum terjadi).
2. Route membuat Unggahan hanya bila kedua nilai ada.
3. Form menandai kedua field sebagai opsional.
4. Tabel antrean mendapat status "menunggu upload" yang **berbeda** dari "belum
   dilaporkan" — keduanya kini tidak bisa dibedakan dari dalam sistem.

Keempatnya lokal dan sudah diidentifikasi. Yang membuat migrasinya murah adalah seam
klien yang sama: mesin baru tidak menyentuh halaman, schema, atau aturan antrean.

## Yang sengaja TIDAK diputuskan sekarang

- **Mesin browser untuk TikTok.** Belum dibangun. Percobaan memakai API untuk keranjang
  dan musik sudah gagal — jangan dicoba lagi tanpa alasan baru.
- **Mesin perangkat untuk Shopee.** Menunggu HP tersedia dan cara kendalinya pasti (ADB,
  scrcpy, atau aplikasi sendiri).
- **Siapa menjalankan pemantauan berkala.** Belum ada scheduler di aplikasi ini (catatan di
  CLAUDE.md menyebut `crontab` masih kosong). Berlaku untuk ketiga kelas mesin.
- **Kapan status dan metrik dibaca balik untuk kelas browser/perangkat.** Untuk kelas API
  sudah terbukti; untuk dua kelas lain belum ada jawabannya, karena tidak ada callback.

## Konsekuensi

- Antrean Auto Schedule untuk Threads dan Facebook tetap memakai Postnify dan sudah
  berfungsi — ADR ini tidak mengubahnya.
- Kapabilitas tiap platform harus bisa dibedakan di kode. Kalau tidak, kelak ada yang
  membangun seolah semua platform bisa diposting lewat API — dan itu akan gagal tepat di
  dua platform yang paling menyakitkan untuk diulang manual.
- Hermes agent tetap tidak terlibat dalam mempublikasikan unggahan: kemampuannya
  berkomentar di postingan Threads yang ramai, bukan mengunggah (lihat `docs/openapi.json`).
