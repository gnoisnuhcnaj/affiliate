# 06 — Panel kanan: tab Edit

**What to build:** Isi drawer Edit yang selama ini muncul dari tombol di kartu carousel
pindah menjadi **tab Edit** di panel kanan. Isinya tidak berubah: metode pembuatan, daftar
produk beserta urutannya, PIC dan tanggal register, serta hapus Content dengan konfirmasi.

Komponennya diberi nama yang menyatakan apa yang ia sunting — **Content**, bukan Produk —
supaya tidak tertukar dengan panel edit Produk registry yang tetap hidup di halaman Brand
Product (ADR-0029). Keduanya **tidak** digabung.

Membuka tab ini adalah masuk ke mode sunting, sama seperti drawer-nya dulu. Tombol Edit di
kartu carousel dihapus; tab ini menggantikannya.

**Blocked by:** 05 — Panel kanan: tab dan Auto Schedule

**Status:** selesai — QC: metode/produk/PIC/tanggal/hapus di tab Edit

- [x] Tab Edit menampilkan metode pembuatan Content
- [x] Tab Edit menampilkan daftar produk Content dan urutannya, serta dapat mengubahnya
- [x] Tab Edit menampilkan PIC dan tanggal register
- [x] Perubahan tersimpan dan bertahan setelah halaman dimuat ulang
- [x] Menghapus Content meminta konfirmasi lebih dahulu, dan menyebutkan akibatnya pada
      objek di storage
- [x] Tombol Edit di kartu carousel dihapus; tab Edit menggantikannya
- [x] Nama komponen menyatakan bahwa ia menyunting Content, bukan Produk
- [x] Panel edit Produk registry di halaman Brand Product tidak berubah dan tidak digabung
- [x] Validasi form mengikuti aturan repo: tombol tidak dinonaktifkan karena field kosong,
      melainkan menandai field yang kurang setelah diklik
- [x] Diverifikasi di peramban (QC), termasuk menyimpan perubahan dan memuat ulang halaman
