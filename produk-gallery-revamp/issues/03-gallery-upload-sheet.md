# 03 — Panel upload Gallery (Sheet) dengan cascade brand → produk → link

Status: resolved

**What to build:** alur upload foto pindah ke panel samping penuh dari kanan, dibuka lewat tombol "+ Upload Foto" di Gallery. Isi panel berurutan: brand (autocomplete yang hanya menampilkan brand yang sudah punya produk terdaftar, tanpa opsi tambah baru, disertai petunjuk ke halaman Produk) → produk (autocomplete cascade dari brand terpilih) → preview link Shopee dan TikTok yang terisi otomatis dan tidak bisa diubah → PIC (autocomplete dengan opsi tambah baru) → area pilih banyak file dengan thumbnail preview dan tombol hapus per file → tombol Upload. Satu sesi = satu produk untuk semua file. Jika produk belum terdaftar untuk brand terpilih, upload diblokir dengan pesan jelas dan link navigasi ke halaman Produk. Tombol hanya aktif saat brand + produk + PIC + minimal satu file terpenuhi. Uploader inline lama dihapus total.

**Blocked by:** 01 (kaitan foto ↔ produk), 02 (komponen autocomplete)

- [x] Panel terbuka dari kanan (komponen sheet), tombol "+ Upload Foto" di Gallery
- [x] Cascade brand → produk berfungsi; hanya brand berproduk yang tampil
- [x] Link Shopee & TikTok tampil read-only setelah produk dipilih
- [x] Multi-file dengan preview dan hapus per file; semua file terkait produk yang sama
- [x] Tanpa produk terdaftar: pesan jelas + link ke halaman Produk, upload tidak bisa lanjut
- [x] Uploader inline lama terhapus; halaman Gallery bersih dari dua jalur upload
- [x] Verifikasi manual penuh di dev server + lint/build hijau
