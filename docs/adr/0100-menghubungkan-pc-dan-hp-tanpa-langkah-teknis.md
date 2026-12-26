# ADR-0100: Menghubungkan PC dan HP tanpa langkah teknis

Tanggal: 2026-12-26
Status: diterima (mengubah ADR-0072, ADR-0084, dan ADR-0086 tentang build customer; melengkapi ADR-0087)

## Konteks

User baru harus mengetik nama PC, mengunduh berkas pairing, memasang aplikasi, lalu melewati sekitar
enam kotak dialog. HP harus sudah siap sebelum bisa dipasangkan, padahal tidak ada panduan untuk
menyiapkannya. HP yang belum memberi izin tidak terlihat sama sekali di website. Selain itu,
installer untuk pelanggan hanya bisa melaporkan status, bukan mengunggah.

## Keputusan

### PC dihubungkan lewat browser

Aplikasi membuat sendiri ID koneksi dan kode pairing sekali pakai, lalu membuka
`/connect-pc` di browser hanya dengan **ID dan hash** kode itu. User yang sudah login menekan
*Hubungkan PC ini*; aplikasi kemudian menukar kodenya. Tidak ada berkas, tidak ada yang diketik, dan
tidak ada rahasia yang lewat browser. Berkas pairing tetap ada untuk aplikasi versi lama.

Aplikasi dan website menampilkan **enam angka yang sama**, diturunkan dari hash. Ini mencegah orang
menyetujui PC milik orang lain lewat link kiriman. Izin yang dibutuhkan, batas jumlah pairing, dan
masa berlaku 10 menit tidak berubah.

Alat USB Android (Platform-Tools) diunduh otomatis dari Google setelah disetujui. Ketentuannya
ditampilkan di halaman yang sama.

### Panduan HP yang mencentang dirinya sendiri

Enam langkah: hubungkan PC, colok HP, izinkan PC, matikan kunci layar, uji gerak, login aplikasi.
Statusnya dihitung dari laporan nyata PC dan HP (`lib/phone-setup.ts`), bukan dari tombol "sudah".
Hanya langkah yang sedang dikerjakan yang terbuka, dengan petunjuk per merek HP.

**Uji gerak** lulus bila PC benar-benar membuka aplikasi di HP dan membaca layarnya, memakai
pemeriksaan akun yang sudah ada. Setelah minimal satu aplikasi login, muncul *siap dipakai*.

Untuk itu Connector kini melapor walau belum ada HP yang bisa dipakai, termasuk HP yang masih
menunggu izin (`unauthorized`). HP seperti itu tampil sebagai "HP baru" sampai namanya terbaca.
Website menawarkan *Lanjutkan* untuk HP yang tercolok tetapi belum selesai disiapkan.

### Satu aplikasi lengkap untuk semua

`pack:customer` sekarang membungkus aplikasi yang sama dengan kantor (`dist-native-control`), tetap
wajib bertanda tangan digital. Mode status saja (`--customer`) tidak lagi dikirim ke pelanggan.
Alamat website ditetapkan saat build lewat `CONNECTOR_ORIGIN`.

### Tidak perlu memasang ulang

- Aplikasi memperbarui dirinya sendiri dari server saat HP tidak sibuk (ADR-0086).
- Perubahan tampilan aplikasi sosial media diselesaikan dengan kalibrasi per HP (ADR-0097/0098),
  bukan rilis baru.
- Installer baru hanya diperlukan bila versi Mobile MCP yang dibungkus berubah.

## Konsekuensi

- Istilah Mobile MCP, ADB, dan pairing tidak lagi muncul di jalur utama. Yang teknis ada di menu
  Bantuan pada ikon aplikasi.
- Nama menu USB debugging per merek berasal dari pengetahuan umum dan bisa berbeda antar versi
  Android; perlu dicocokkan dengan HP asli.
- HP yang USB debugging-nya mati tidak bisa dideteksi dari PC, jadi langkah itu hanya bisa menunggu.
- Penandatanganan Windows masih membutuhkan sertifikat berbayar sebelum installer pelanggan bisa
  dibuat.
- Belum diuji di Windows dan HP asli; yang diuji adalah kode aplikasi dengan Electron dan ADB tiruan
  terhadap database sungguhan.
