# 05 — Panel kanan: tab dan Auto Schedule

**What to build:** Panel kanan menjadi bertab: **Overview**, **Auto Schedule**, dan **Edit**.
Overview adalah tab default dan untuk sekarang kosong — bentuknya belum diputuskan, dan
mengosongkannya adalah keputusan sadar supaya tidak ada yang salah sangka.

Tab Auto Schedule bekerja persis seperti panel kanan halaman Auto Schedule hari ini, **tanpa
carousel** — fotonya sudah ada di panel tengah. Isinya: editor caption bersama, editor
komentar berisi link affiliate terkunci, dan baris status tiap platform dengan tombol Post
per langkah yang menawarkan Auto maupun Manual.

Komponennya **dipakai ulang apa adanya**, bukan disalin: keduanya sudah berupa komponen
terpisah yang menerima data lewat props, sehingga halaman lama tidak perlu disentuh
(ADR-0028). Materi bersama diambil saat sebuah Content dipilih, bukan saat halaman dimuat —
membuat draft untuk seluruh library berarti menulis puluhan baris untuk satu yang dilihat.

**Blocked by:** 04 — Panel kiri

**Status:** selesai — QC: caption+komentar+4 baris platform, lapor manual berfungsi

- [x] Panel kanan menampilkan tiga tab, dengan Overview sebagai default
- [x] Tab Overview tampil kosong dengan penanda yang jelas bahwa isinya belum ditentukan
- [x] Tab Auto Schedule menampilkan editor caption dan editor komentar
- [x] Editor komentar memuat link affiliate yang tidak dapat dihapus seperti huruf biasa
- [x] Tab Auto Schedule menampilkan baris status setiap platform tujuan
- [x] Setiap baris platform menawarkan tombol Post dengan pilihan Auto dan Manual
- [x] Baris platform sumber tidak menawarkan tombol Post
- [x] Content tanpa baris antrean menampilkan seluruh platform dengan alasan yang dapat
      dibaca, bukan empat baris abu tanpa keterangan
- [x] Materi bersama diambil saat Content dipilih, bukan saat halaman dimuat
- [x] Editor terkunci bila materi sudah terkunci, dengan keterangan yang menjelaskan sebabnya
- [x] Draft yang belum tersimpan memberi peringatan sebelum dibuang
- [x] Memilih Content lain mempertahankan tab yang sedang dibuka
- [x] Halaman Auto Schedule yang lama tetap berjalan tanpa perubahan
- [x] Diverifikasi di peramban (QC), termasuk menekan Post dan melihat hasilnya tercatat
