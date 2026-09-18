# 08 — Pembersihan: yang dihapus

**What to build:** Setelah aksinya punya rumah baru, tombol-tombol lama berhenti menjadi
duplikat dan jalan buntu. Ini tiket pembersihan yang membuat halaman punya **satu** cara
untuk setiap pekerjaan.

Yang hilang: **Quick Report** dari carousel **dan** dari baris tabel (pelaporan Unggahan
non-TikTok sudah punya jalurnya sendiri — tombol Post per platform dengan pilihan Manual,
yang mencatat lewat fungsi yang sama); **kolom aksi melayang** di kanan kartu carousel;
**tombol Edit** di kartu; **pagination** di bawah kartu; dan **tombol Caption Template**.
Konsekuensi terakhir diterima sadar: template caption global menjadi beku pada nilai
terakhirnya dan tidak lagi dapat diubah dari UI (ADR-0028/0029).

**Blocked by:** 05 — Panel kanan: tab dan Auto Schedule; 06 — Panel kanan: tab Edit

**Status:** selesai — Quick Report, kolom aksi, tombol Edit kartu, Caption Template

- [x] Quick Report tidak lagi muncul di carousel
- [x] Quick Report tidak lagi muncul di baris tabel
- [x] Kolom aksi melayang di kanan kartu carousel dihapus
- [x] Tombol Edit di kartu carousel dihapus
- [x] Pagination di bawah kartu carousel dihapus
- [x] Tombol Caption Template dihapus dari halaman Content
- [x] Tidak ada kode mati yang tersisa dari komponen yang kehilangan pemanggilnya
- [x] Tidak ada tombol tersisa di halaman yang membuka jalan buntu
- [x] `pnpm test`, `pnpm lint`, dan pemeriksaan tipe bersih
- [x] Diverifikasi di peramban (QC)
