# ADR-0098: Alur upload HP diajarkan agent, tombol Posting tetap milik aplikasi

Tanggal: 2026-12-26
Status: diterima (memperluas ADR-0097; melengkapi ADR-0026 dan ADR-0089)

## Konteks

ADR-0097 membuat pelanggan bisa mengajarkan alur HP sendiri, tetapi hanya untuk membaca. Langkah
upload masih ditulis sebagai kode di Connector, padahal justru itu yang menghentikan jadwal saat
tampilan aplikasi berubah atau berbeda antar HP. Upload tidak bisa dibatalkan setelah tayang, jadi
aturan alur baca saja tidak cukup.

## Keputusan

Jenis alur baru `upload_post` untuk **Shopee, TikTok, Instagram, dan Facebook**. Langkah dari menu utama sampai layar
terakhir bisa diajarkan per HP. Yang **tidak** bisa diajarkan:

- **Isi postingan.** Alur hanya menunjuk kolomnya. Video, caption, dan nama produk selalu diambil
  dari Content yang dijadwalkan.
- **Akun.** Connector membuka aplikasi dan memastikan akunnya sebelum langkah pertama.
- **Tombol Posting.** Langkah terakhir (`publish`) hanya memberi tahu letaknya. Connector yang
  menekannya, sekali, setelah caption terlihat di layar. Deteksi hasil, status `uncertain`, dan
  pencegahan posting dobel tidak berubah.

Setiap alur wajib memilih video, mengisi caption, dan berakhir di tombol Posting. Shopee juga
wajib memasang produk (ADR-0026); langkah produk ditandai `each: "product"` dan diulang per produk.

### Tidak ada yang tayang selama kalibrasi

- **Saat belajar**, server memeriksa setiap ketukan agent terhadap layar HP saat itu dan menolak
  tombol Posting serta tombol berakibat lainnya (`lib/agent-mcp/native-tap-guard.ts`). Bila layar
  tidak terbaca, ketukan juga ditolak. Ini penegakan di server, bukan hanya instruksi ke agent.
- **Saat diuji**, Connector menjalankan alur lewat jalur upload yang sama dengan Content asli, lalu
  menutup aplikasi di depan tombol Posting. Foto layar terakhirnya ditampilkan di website.
- **Sebelum dipakai**, orang harus menyetujui lewat dialog yang menyebut bahwa jadwal berikutnya
  akan tayang ke publik.

Video contoh disalin ke galeri HP saat kalibrasi dimulai dan dihapus lagi setelah selesai.

### Bila langkahnya tidak cocok lagi

> Diubah ADR-0109 (2026-12-29): HP yang sudah dikalibrasi tidak lagi memakai langkah bawaan sebagai
> cadangan, juga saat server tidak menjawab. Upload gagal sebelum ada yang terbit.

Alur berhenti sebelum ada yang tayang, jadi Connector mengulang dengan **langkah bawaan** dan jadwal
tetap punya kesempatan berhasil. Setelah dua kali berturut-turut, alur ditandai rusak di langkah
itu dan tidak dipakai sampai dikalibrasi ulang. HP terkunci atau logout tidak dihitung dan tidak
diulang.

### Status upload berdasarkan bukti

Label **Calibrated** untuk upload, keranjang, dan komentar dulu selalu hijau. Sekarang labelnya
mengikuti pekerjaan terakhir di HP itu: *Terakhir berhasil*, *Terakhir gagal*, *Perlu dicek*, atau
*Belum dicoba*. Kartu HP menampilkan Error bila pekerjaan terakhir gagal karena tombol tidak ketemu.

## Konsekuensi

- Connector bertanya sekali per job (`get_upload_flow`) apakah HP itu punya alur. Tanpa jawaban,
  langkah bawaan dipakai, jadi gangguan server tidak menghentikan upload.
- Setiap ketukan agent selama kalibrasi membutuhkan satu pembacaan layar tambahan, sehingga
  belajar sedikit lebih lambat. Di luar kalibrasi tidak ada perubahan.
- Hanya untuk satu video per Content. Foto dan carousel tetap memakai langkah bawaan.
- Langkah awal tiap platform (`SUGGESTED_UPLOAD_STEPS`) berasal dari pengetahuan langkah bawaan dan
  belum terbukti di HP asli. Itu titik mulai untuk agent, bukan alur yang boleh dipakai tanpa uji.
- Komentar link Facebook dan keranjang TikTok tetap pekerjaan terpisah dengan langkah bawaan.
