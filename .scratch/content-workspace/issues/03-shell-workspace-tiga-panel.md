# 03 — Shell Workspace: morph, tiga panel fixed, panel tengah

**What to build:** Menekan sebuah thumbnail di galeri membuka **Workspace**: tiga panel
berdampingan dengan lebar tetap, tumbuh melebar dari kartu yang ditekan, dan menutup kembali
ke galeri lewat tombol di header.

Panel tengah menampilkan Content yang dipilih: kartu 9:16 yang mengisi tinggi panel, dengan
strip slide di kirinya untuk berpindah slide **di dalam** Content itu. Carouselnya terkunci
pada satu Content — panah, swipe antar-Content, dan pagination dihapus, sehingga tidak ada
jalan berpindah Content dari panel tengah (ADR-0028). Berpindah Content hanya dari panel
kiri.

Panel kiri dan kanan untuk sementara kosong — tiket berikutnya mengisinya.

**Blocked by:** 02 — Chrome halaman

**Status:** ready-for-agent

- [ ] Menekan thumbnail membuka tiga panel, dan kartunya melebar dari thumbnail yang ditekan
- [ ] Menutup Workspace mengembalikan ke galeri, dan pilihan Content ikut dikosongkan
- [ ] Lebar tiga panel tetap dan tidak dapat digeser; tidak ada gagang geser
- [ ] Panel tengah menampilkan kartu 9:16 yang tingginya mengikuti tinggi panel
- [ ] Strip slide tampil di kiri kartu dan berpindah slide di dalam Content yang sama
- [ ] Tidak ada panah, tidak ada swipe antar-Content, tidak ada pagination
- [ ] Kartu tidak menawarkan aksi apa pun — tidak ada tombol Edit maupun tombol laporan
- [ ] Galeri tetap ter-mount di belakang Workspace, sehingga morph punya tempat kembali
- [ ] Pilihan Content tercermin di URL sehingga dapat dibagikan, dan dikosongkan saat kembali
- [ ] Berpindah ke Content lain di dalam Workspace terjadi seketika, tanpa animasi
- [ ] Diverifikasi di peramban (QC), termasuk bahwa tidak ada cara berpindah Content dari
      panel tengah
