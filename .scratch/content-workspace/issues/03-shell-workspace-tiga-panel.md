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

**Status:** selesai — QC: morph, 3 panel 251/780/338, terkunci satu Content

- [x] Menekan thumbnail membuka tiga panel, dan kartunya melebar dari thumbnail yang ditekan
- [x] Menutup Workspace mengembalikan ke galeri, dan pilihan Content ikut dikosongkan
- [x] Lebar tiga panel tetap dan tidak dapat digeser; tidak ada gagang geser
- [x] Panel tengah menampilkan kartu 9:16 yang tingginya mengikuti tinggi panel
- [x] Strip slide tampil di kiri kartu dan berpindah slide di dalam Content yang sama
- [x] Tidak ada panah, tidak ada swipe antar-Content, tidak ada pagination
- [x] Kartu tidak menawarkan aksi apa pun — tidak ada tombol Edit maupun tombol laporan
- [x] Galeri tetap ter-mount di belakang Workspace, sehingga morph punya tempat kembali
- [x] Pilihan Content tercermin di URL sehingga dapat dibagikan, dan dikosongkan saat kembali
- [x] Berpindah ke Content lain di dalam Workspace terjadi seketika, tanpa animasi
- [x] Diverifikasi di peramban (QC), termasuk bahwa tidak ada cara berpindah Content dari
      panel tengah
