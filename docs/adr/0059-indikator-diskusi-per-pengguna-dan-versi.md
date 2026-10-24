# ADR-0059 — Indikator diskusi per pengguna dan versi

Tanggal: 2026-10-24
Status: Implementasi lokal; rollout dan QC lengkap belum diverifikasi

## Konteks

Staff dan Creator membutuhkan indikator pesan baru tanpa mengubah arti Status review atau badge koneksi. Riwayat lama tidak boleh tiba-tiba menjadi unread. Read state satu pengguna tidak boleh menghilangkan indikator pengguna lain.

## Keputusan

- Receipt persisten memakai pasangan revision ID + principal (`staff:<id>` atau `freelancer:<profileId>`). Principal berasal dari autentikasi server, bukan body request.
- Pesan mendapat ordinal sequence database. Penulisan chat/review dan receipt memakai transaction lock kiriman yang sama. Pagination serta urutan chat memakai ordinal, bukan timestamp dan ID acak.
- Receipt hanya maju, bound pada exact message ID dalam kiriman dan versi yang benar. POST memvalidasi principal aktif, ownership Creator, same origin dan JSON maksimal 1024 byte. GET tidak mengubah receipt.
- Migration 0062 menyimpan baseline global satu kali pada maksimum ordinal pesan existing. Pesan dengan ordinal di bawah/sama baseline dan pesan sendiri tidak dihitung. Baseline hilang/tidak valid menolak projection, bukan menghitung semua riwayat sebagai baru.
- UI menampilkan hitungan hanya dalam kolom Diskusi dan di samping Status. Klik membuka versi unread paling awal. Tidak ada badge global, toolbar atau tab versi.
- Receipt dikirim setelah room aktif, tab visible/focused, dan bagian akhir pesan terbaru terlihat di viewport browser serta timeline berada di bawah. Membuka preview atau panel offscreen tidak cukup. Request menangkap ID pesan yang sudah dirender; pesan masuk sesudahnya tidak ikut dibaca.
- Invalidation receipt hanya dikirim jika watermark maju. Event existing memuat submission ID dan owner ID saja, tanpa identitas pembaca/watermark. Subscriber berhak mungkin refetch redundan; setiap response menghitung ulang untuk principal sendiri. Receipt yang sama tidak memicu siklus notifikasi.

## Rollout dan konsekuensi

Backup database dahulu. Hentikan/drain seluruh writer aplikasi sebelum auto-migration dan aktifkan versi baru setelah migration selesai; sequence allocation bukan urutan commit lintas transaksi dan baseline tidak boleh diaktifkan sambil writer lama masih berjalan. Jangan menjalankan ulang/reset baseline sesudah aktivasi. Ini additive, tanpa backfill receipt staff × versi atau penghapusan histori.

Cursor pagination lama perlu refetch setelah rollout. Bigint diekspos sebagai number dalam batas safe integer JavaScript; baseline di luar batas ditolak. Perubahan dashboard ini tidak mengubah kontrak API agent/MCP.

Test disposable PGlite dan browser fixture sintetis memverifikasi bagian dari perilaku; belum menjadi bukti PostgreSQL produksi, multi-device realtime, atau seluruh matriks race/permission/browser. Tidak ada deployment atau mutasi produksi dari sesi implementasi ini.
