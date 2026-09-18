# 04 — Panel kiri: daftar library dan chip status

**What to build:** Panel kiri Workspace menjadi daftar kerja sekaligus pemilih: satu kartu
per Content, seluruh library, urut terbaru dulu. Setiap kartu menampilkan thumbnail kecil,
ID Content, dan empat chip status platform, sehingga satu Content yang masih berutang
Threads dan Shopee terbaca sebagai satu pekerjaan dengan dua keadaan.

Memilih sebuah kartu menggantikan Content di panel tengah. Kartu yang sedang dipilih
ditandai. Content yang tidak punya baris antrean tetap muncul dengan keadaannya sendiri —
bukan hilang dari daftar.

Data dan keadaan chip datang dari modul murni yang sudah diuji di tiket 01; komponen ini
tidak menghitung keadaannya sendiri.

**Blocked by:** 01 — Aturan baris Workspace dan endpoint; 03 — Shell Workspace

**Status:** selesai — QC: 4 kartu, 18 chip, tab bertahan saat ganti Content

- [x] Panel kiri menampilkan seluruh library, bukan hanya Content yang ber-antrean
- [x] Setiap kartu menampilkan thumbnail, ID Content, dan empat chip platform
- [x] Urutan chip sama di setiap kartu, mengikuti urutan platform yang ditetapkan proyek
- [x] Kartu reel menampilkan bingkai videonya, bukan kotak kosong
- [x] Keadaan tiap chip membedakan setidaknya: selesai, menunggu, dikirim, gagal, dan tidak
      ada antrean
- [x] Memilih kartu menggantikan Content di panel tengah
- [x] Kartu yang dipilih ditandai dengan jelas
- [x] Daftar urut terbaru dulu dan urutannya tidak berubah sendiri saat status berubah
- [x] Daftar dapat digulir tanpa membuat halaman ikut bergulir
- [x] Tidak ada filter di panel ini — bentuknya belum diputuskan (ADR-0030)
- [x] Diverifikasi di peramban (QC)
