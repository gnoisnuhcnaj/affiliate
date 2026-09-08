# 06 — Periksa koneksi mesin sekarang juga

**What to build:** Halaman Akun punya tombol "Periksa Sekarang" yang menanyakan mesin
publikasi Akun mana saja yang benar-benar masih tersambung, lalu memperbarui kolom statusnya.
Tanpa ini, Akun yang baru disambungkan akan terus tertulis "Belum Terhubung" walau
sebenarnya sudah benar — karena menyambungkan tidak pernah memverifikasi.

Endpointnya sudah ada dan sengaja bisa dipanggil tangan: belum ada scheduler di aplikasi ini,
dan ADR-0021 menunda keputusan siapa yang menjalankannya.

**Blocked by:** 05 — Sambungkan dan lepas Akun dari mesin

**Status:** resolved

- [ ] Tombol "Periksa Sekarang" di halaman Akun, memanggil sinkronisasi koneksi
- [ ] Status tiap Akun diperbarui dari apa yang mesin daftarkan, bukan dari flag mesin
- [ ] Akun tanpa mapping dibiarkan "Belum Terhubung", tidak pernah ditandai gagal
- [ ] Mesin yang tidak bisa dihubungi tidak menandai apa pun sebagai putus — kegagalan
      jaringan bukan bukti Akun mati
- [ ] Kegagalan karena mesin belum dikonfigurasi ditampilkan sebagai pesan, bukan status
- [ ] Tabel dimuat ulang setelah pemeriksaan selesai
- [ ] `pnpm test` hijau, dan QC browser dengan assertion DOM di task space `Affiliate-QC`
