# 11 — Filter daftar dan pemindahan aksi ke panel rincian

**What to build:** Daftar di panel kiri bisa disaring ke yang memang perlu ditindaklanjuti,
dan seluruh aksi berpindah ke panel rincian di kanan. Daftar kiri menjadi murni navigasi,
sehingga ia bisa dipersempit tanpa kehilangan fungsi. Persetujuan massal dihapus bersama
kotak centangnya: yang dipilih kini adalah Content, sedangkan yang disetujui adalah
Content × platform.

**Blocked by:** 10 — Dua panel: daftar Content dan panel rincian

**Status:** superseded (2026-12-24) — ADR-0028, ADR-0030

- [ ] Filter di kepala panel kiri membatasi daftar ke Perlu Tindakan, Dikirim, Selesai, atau
      Semua
- [ ] Perlu Tindakan menjadi keadaan awal, sehingga membuka halaman langsung menunjukkan
      pekerjaan, bukan riwayat
- [ ] Kotak centang dan persetujuan massal dihapus
- [ ] Menyetujui dilakukan per platform dari panel rincian
- [ ] Menutup manual dan memperbaiki unggahan tersedia di panel rincian
- [ ] Caption dan tanggal baris masih bisa disunting sebelum disetujui, dari panel rincian
- [ ] Baris gagal menampilkan alasannya di panel rincian, bukan tersembunyi
- [ ] Tautan hasil unggahan tampil di panel rincian begitu baris selesai
- [ ] `pnpm test` hijau, dan QC browser di task space `Affiliate-QC` dengan assertion DOM

## Comments

- 2026-12-24: filter dan aksi kini berada di panel Workspace.
