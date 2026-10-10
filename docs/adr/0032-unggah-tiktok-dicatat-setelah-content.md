# Unggahan TikTok dicatat setelah Content, bukan di formnya

Tanggal: 2026-09-25
Status: diterima — sebagian superseded

## Pembaruan status (2026-10-09)

Keputusan memisahkan registrasi Content dari pencatatan Unggahan TikTok tetap berlaku. Prasyarat TikTok untuk platform lain (keputusan 3 dan konsekuensi antrean di bawah) sudah tidak berlaku: Akun Konten menentukan akun tujuan tanpa menunggu Unggahan TikTok. Mark "Isi TikTok" juga sudah dihapus. Quick Report yang disebut masih hidup di bawah adalah keadaan historis; fitur tersebut dihapus oleh [ADR-0033](0033-quick-report-dipercrumbs.md). Pencatatan TikTok sekarang melalui Post → Manual di panel Workspace.

## Konteks

Sejak 2026-09-18 (ADR-0022) form `POST /api/contents` mewajibkan dua field:
**Akun TikTok** dan **Link TikTok**. Keduanya membuat satu Unggahan TikTok di
transaksi yang sama dengan Content.

Aturan itu lahir dari masalah nyata: dari dalam sistem, Content yang belum
pernah diunggah ke TikTok dan Content yang sudah diunggah tapi belum dilaporkan
terlihat **identik** — keduanya tidak punya Unggahan TikTok. Tidak ada query yang
bisa memisahkannya, jadi satu-satunya cara menutup celah itu adalah bertanya
di muka.

Tapi bentuknya keliru. Field itu menyuruh operator **melaporkan sesuatu yang
belum ada** tepat di saat ia sedang membuat foto, bukan saat ia mengunggahnya:

1. Empat field (PIC, Metode Creation, Produk, lalu Akun + Link TikTok) harus
   terisi sebelum satu foto bisa masuk — sementara dua field terakhir bukan
   bagian dari "membuat foto".
2. Unggahan TikTok **tidak bisa diotomasi** (`API_SERVABLE_PLATFORMS` hanya
   `threads` dan `facebook`, ADR-0022), jadi operator yang akan mengetik
   `tiktokLink` adalah orang yang sama yang baru saja mengunggah — tetapi
   selector Akun memaksa dia mencari username dulu, dan itu langkah yang
   bisa diرقمkan belakangan.
3. Menu **Quick Report** di `/content` tetap menyediakan jalur yang sama, jadi
   operator punya dua tempat untuk satu tugas, dengan aturan yang berbeda
   (Quick Report bisa multi-platform, form ini satu).

Ditambah bug yang ditemukan saat mengerjakan tiket ini:
`app/api/auto-schedule/backfill-tiktok`
memakai regex `^\d{4}-\d{2}-\d{2}$` — hanya menerima tanggal. Nilai
`2026-09-05T14:30` dari dialog gagal cocok, lalu **langsung diganti
`businessDateToday()`** tanpa suara. Jam yang diketik operator hilang, dan
setiap baris TikTok di panel terbaca sebagai tanggal tanpa waktu.

## Keputusan

**Content dibuat tanpa unggahan TikTok. Unggahan TikTok dicatat belakangan,
dari baris TikTok di panel kanan Workspace.**

1. **Field `tiktokAccountId` dan `tiktokLink` dihapus dari form upload.**
   `POST /api/contents` tetap menerima keduanya bila ada (backward compatible
   untuk klien lain), tapi memvalidasi **hanya bila salah satu diisi** — setengah
   pasangan bukan publikasi, dan Unggahan dengan akun tapi tanpa link akan
   menyesatkan. `createMediaItem` menerima `tiktok: {...} | null` dan membuat
   Unggahan hanya bila `tiktok` tidak null.

2. **Baris TikTok di panel kanan selalu nyala** dan membawa tombol **Post**
   (dropdown `Auto` / `Manual`, sama seperti baris platform lain). Opsi `Auto`
   **dimatikan** dengan badge "Not supported" — mesin posting belum mendukung
   TikTok, dan menampilkan tombol hidup di sini akan berjanji sesuatu yang
   tidak bisa dilakukan. `Manual` membuka `TiktokBackfillDialog` yang sudah
   ada. Tombol ini **hanya muncul saat Unggahan belum ada**; begitu tercatat,
   yang tersisa adalah `Open` seperti baris selesai lainnya.

   Badge dan step-nya juga menyesuaikan: tanpa Unggahan, TikTok membaca
   **"Belum tayang"** dengan step yang belum `completed` — bukan `Completed`
   seperti sebelumnya. Badge hijau di atas baris platform yang abu-abu
   mengklaim pekerjaan yang belum terjadi.

3. **Platform di bawahnya** (Threads, Facebook, Shopee) **abu-abu dengan tooltip
   "Harus upload di TikTok terlebih dahulu"** selama Unggahan TikTok belum ada.
   Ini bukan dekorasi — `buildCandidatesForContent` sudah `return []` tanpa
   publikasi sumber, jadi tidak ada antrean yang bisa dibangun dan tidak ada
   Akun yang bisa dipilih. Badge "No Account" yang lama akan mengirim operator
   ke tempat yang salah (mendaftarkan Akun) untuk masalah yang tidak soal Akun.

4. **`parsePublicationDate` dipakai di route backfill.** Menerima
   `YYYY-MM-DD` dan `YYYY-MM-DDTHH:mm` dan menyimpan keduanya sebagai **instant
   UTC** — nilai yang diketik operator dibaca sebagai WIB lalu dikonversi, bukan
   disimpan mentah. Menyimpan string tanpa zona adalah pilihan yang tampak
   paling jujur dan justru salah: `new Date('2026-09-05T14:30')` tanpa zona
   dibaca sebagai UTC, lalu `formatWib` menampilkannya sebagai **21.30** — tujuh
   jam meleset di server UTC seperti di Dockerfile. Diperbaiki dengan
   mendelegasikan ke `parseManualTime`, yang sudah menuliskan bentuk instant
   yang sama untuk jalur manual.

Konsekuensi yang diterima:

- Content yang dibuat tanpa diunggah ke TikTok **tidak langsung punya antrean** —
  dan memang tidak bisa punya: tanpa publikasi sumber tidak ada yang bisa
  disalin. `POST /api/auto-schedule/backfill-tiktok` sudah memanggil
  `buildQueueForContent` setelah Unggahan dibuat, jadi antrean terbentuk begitu
  sumbernya dicatat.
- `validateTiktokPublication` tetap ada dan tetap dipakai — kini hanya
  di-backfill, tempat pasangan itu memang wajib.

## Alternatives yang dipertimbangkan

- **Biarkan field, jadikan opsional di UI saja.** Menolak karena server masih
  memvalidasinya, jadi form dan server akan berbeda pendapat.
- **Pindahkan field TikTok ke tab terpisah di dialog upload.** Menolak karena
  memindahkan masalah yang sama (melaporkan sebelum mengunggah) ke tempat lain.
- **Hapus `TiktokBackfillDialog` dan buat form baru.** Menolak karena dialog
  yang ada sudah punya kolom yang tepat (Tanggal & jam, Akun, Link, konfirmasi
  keranjang) dan sudah terhubung ke badge "Isi TikTok" di panel kiri.

## Dampak

- `validateTiktokPublication` tidak lagi dipanggil dari `POST /api/contents`
  pada form UI, hanya dari route backfill.
- `gallery-upload-sheet.tsx` kehilangan state `tiktokAccountId`, `tiktokLink`,
  `tiktokAccounts`, dan `tiktokLinkField`.
- Quick Report (masih hidup di `/content`) tetap bisa membuat Unggahan TikTok —
  jalur itu tidak dihapus, hanya bukan satu-satunya lagi.
