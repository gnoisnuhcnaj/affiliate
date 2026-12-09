# ADR-0090: Snapshot gambar dasar lampiran frame diskusi ke object storage

- **Status:** Diterima
- **Tanggal:** 2026-12-09
- **Memperbarui:** ADR-0066 (preview Creator Space tetap iframe Google Drive)

## Konteks

Staff dapat menangkap frame dari preview Creator Space, memberi coretan/teks, lalu mengirimnya ke diskusi. Coretan dan teks disimpan sebagai JSON pada kolom `freelance_discussion_messages.attachment` (migration 0101). Preview media `creator-space-links-v1` adalah iframe Google Drive lintas origin, sehingga browser tidak dapat membaca pikselnya; sebelum keputusan ini gambar dasar lampiran hanya placeholder, lalu sementara diambil langsung dari thumbnail publik Google Drive.

Mengambil gambar dasar langsung dari Drive setiap kali lampiran dibuka membuat catatan review bergantung pada file milik creator: bila file dihapus, dipindah, atau akses publiknya dicabut, gambar pada bukti review lama ikut hilang.

## Keputusan

Mengikuti pola umum tool review media: **anotasi vektor di database, gambar biner di object storage, dibaca lewat route aplikasi yang terotorisasi**.

1. **Preview tetap Google Drive.** Playback video/foto tidak disalin ke storage (ADR-0066 tetap berlaku); hanya frame yang dikirim ke diskusi yang di-snapshot.
2. **Snapshot saat kirim (`lib/discussion-frame-snapshot.ts`).** Untuk lampiran `mediaKind: 'drive'`, server mengambil `https://drive.google.com/thumbnail?id=<fileId>&sz=w1000` **di luar transaksi DB**, mengikuti redirect secara manual hanya ke `drive.google.com` dan `lh3.googleusercontent.com` (HTTPS, tanpa port/userinfo, maks 4 hop, timeout 8 detik, maks 4 MB), memvalidasi magic bytes JPEG/PNG/WebP, lalu mengunggah ke storage.
3. **Key storage** `discussion/frames/<sha256-40hex>.<jpg|png|webp>`, deterministik dari `submissionId + authorKey + requestId + fileId`, sehingga retry request yang sama memakai satu objek. Prefix ini sengaja **tidak** ditambahkan ke `safeMediaObjectKey`, sehingga tidak dapat dibaca melalui route media publik `/photos`/`/videos`.
4. **Database** menyimpan key pada field server-only `attachment.snapshotKey`. Parser input klien (`parseDiscussionFrameAttachment`) membangun ulang field yang dikenal saja, sehingga klien tidak dapat menyisipkan key. Perbandingan idempotensi request tetap memakai attachment yang sudah di-parse (tanpa key).
5. **Akses** lewat `GET /api/creator-space/review/[id]/messages/[messageId]/frame` (staff, `/creator-space: view`) dan `GET /api/creator-space/submissions/[id]/messages/[messageId]/frame` (creator pemilik kiriman). DTO diskusi hanya memuat `attachment.snapshotUrl`, tidak pernah key bucket. Response `Cache-Control: private, max-age=31536000, immutable` karena key tidak berubah per pesan.
6. **Best-effort.** Bila storage belum dikonfigurasi atau Drive menolak, pesan tetap terkirim tanpa snapshot dan tampilan jatuh ke thumbnail Drive langsung. Snapshot yang tidak dirujuk pesan tersimpan (request gagal, atau replay yang sebelumnya tersimpan tanpa snapshot) dihapus best-effort.

## Konsekuensi

- Bukti review frame tetap utuh walaupun creator mengubah atau mencabut file Drive.
- Gambar dasar untuk media Drive adalah **thumbnail/cover dari Google Drive**, bukan frame persis pada detik video di-pause; posisi playback iframe lintas origin tidak dapat dibaca. Frame persis memerlukan salinan video di storage sendiri dan tidak dilakukan sekarang.
- Lampiran yang terkirim sebelum keputusan ini tidak di-backfill dan tetap memakai thumbnail Drive langsung.
- Upload lokal menulis ke bucket development (`affiliate-development`), produksi ke bucket produksi; ukuran per frame ±100–200 KB. Tidak ada migration DDL baru.
- Pengiriman pesan berlampiran frame Drive bertambah latensi satu kali unduh thumbnail (biasanya <2 detik, dibatasi timeout 8 detik).
