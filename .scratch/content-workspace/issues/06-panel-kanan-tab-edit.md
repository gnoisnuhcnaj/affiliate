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

**Status:** ready-for-agent

- [ ] Tab Edit menampilkan metode pembuatan Content
- [ ] Tab Edit menampilkan daftar produk Content dan urutannya, serta dapat mengubahnya
- [ ] Tab Edit menampilkan PIC dan tanggal register
- [ ] Perubahan tersimpan dan bertahan setelah halaman dimuat ulang
- [ ] Menghapus Content meminta konfirmasi lebih dahulu, dan menyebutkan akibatnya pada
      objek di storage
- [ ] Tombol Edit di kartu carousel dihapus; tab Edit menggantikannya
- [ ] Nama komponen menyatakan bahwa ia menyunting Content, bukan Produk
- [ ] Panel edit Produk registry di halaman Brand Product tidak berubah dan tidak digabung
- [ ] Validasi form mengikuti aturan repo: tombol tidak dinonaktifkan karena field kosong,
      melainkan menandai field yang kurang setelah diklik
- [ ] Diverifikasi di peramban (QC), termasuk menyimpan perubahan dan memuat ulang halaman
