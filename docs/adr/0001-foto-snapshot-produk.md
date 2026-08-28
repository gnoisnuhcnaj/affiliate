# Foto menyimpan snapshot produk, bukan referensi hidup

Tanggal: 2026-08-15
Status: **sebagian digantikan** oleh [ADR-0003](0003-link-produk-live-dan-akun-affiliate.md) (2026-08-23) — link kini di-resolve LIVE dari produk saat task diambil; keputusan di bawah masih berlaku untuk identitas produk. Pemetaan satu-foto-satu-produk digantikan oleh [ADR-0008](0008-multi-produk-per-content.md) (2026-08-26) — snapshot pindah ke baris relasi `content_products`, prinsip snapshotnya tetap.

Foto gallery bisa dihubungkan ke produk terdaftar, tetapi ~~link (Shopee/TikTok)~~ dan identitas produk (nama, brand) disalin sebagai snapshot ke foto pada momen link — ~~perubahan produk sesudahnya tidak retro-propagate ke foto~~ untuk identitas produk. Kita memilih snapshot karena komentar yang sudah tersebar tidak bisa diubah: foto yang pernah diposting dengan link A harus tetap memegang link A meski link produk kemudian diganti B, supaya riwayat posting (`captionUsed`, link di payload) selalu konsisten dengan yang benar-benar terposting. Konsekuensinya: mengubah link produk hanya memengaruhi posting masa depan setelah foto di-relink ke produk tersebut.

**Revisi 2026-08-23:** alasan audit-riwayat ternyata sudah tercakup oleh `postings.captionUsed` (yang merekam caption + link yang benar-benar terposting), sementara biaya operasional relink manual setiap kali link affiliate mati terbukti memberatkan. Link sekarang live dari kondisi produk terbaru; snapshot tetap dipakai untuk nama/brand produk di foto.

**Revisi 2026-08-26:** satu konten kini menampilkan daftar produk berurutan lewat tabel `content_products`; keenam kolom snapshot di tabel `contents` (dulu `photos`) dihapus. Prinsip "snapshot saat momen link" pindah utuh ke baris relasi — lihat [ADR-0008](0008-multi-produk-per-content.md).
