# ADR-0093: Upload HP Berhenti Sebelum Terbit Bila Akun, Media, atau Keranjang Tidak Pasti

Tanggal: 2026-12-24
Status: diterima (memperketat [ADR-0026](0026-shopee-satu-tahap-keranjang-jadi-prasyarat.md), [ADR-0077](0077-transfer-media-r2-ke-galeri-hp.md), [ADR-0080](0080-upload-tiktok-organik-review-kesiapan-dan-antrean-keranjang-tertunda.md), dan [ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md))

## Konteks

Driver HP melanjutkan alur ketika sebuah elemen tidak ditemukan, sehingga posting yang salah atau tidak lengkap bisa terbit dan tercatat berhasil. Postingan yang sudah tayang tidak bisa ditarik; pekerjaan yang gagal sebelum tombol terbit bisa diulang.

## Keputusan

1. **Akun aktif dibaca dari tab Profil** untuk TikTok, Instagram, dan Shopee sebelum upload, keranjang, atau komentar, karena beranda tidak menampilkan handle. Akun lain yang aktif diganti; bila gagal → `account_switch_failed`. Handle yang tidak terbaca tidak dianggap salah akun (diubah oleh [ADR-0101](0101-tidak-posting-bila-akun-aktif-tidak-terbaca.md)). Facebook dikecualikan karena hanya menampilkan nama.
2. **Tidak terbit** bila media (`media_not_found`), kolom caption (`caption_field_not_found`), atau keranjang Shopee (`cart_attach_failed`) tidak ditemukan.
3. **Keranjang TikTok susulan** hanya disimpan bila setiap produk dipilih berdasarkan nama (`cart_product_not_found`). Hasil pencarian Shopee harus memuat minimal separuh kata nama produk registry.
4. **Carousel ditolak untuk HP** di planner, dispatch, dan connector (`carousel_not_supported`): alur galeri memilih satu berkas. Terbitkan manual atau lewat Buffer sampai pemilihan banyak berkas dikalibrasi di HP nyata.
5. **Content foto** tidak memakai tab Video maupun mode Reel.
6. Laporan hasil akhir dicoba ulang sampai sekitar 50 detik.

## Konsekuensi

- Setiap upload bertambah belasan detik untuk pemeriksaan akun.
- Nama produk registry yang jauh berbeda dari etalase TikTok/Shopee akan gagal dengan pesan jelas, bukan memasang produk lain.
- Alur baru diuji dengan layar tiruan; perlu satu percobaan per platform di HP nyata sebelum dipakai massal.
