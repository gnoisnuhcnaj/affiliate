# ADR-0103: Pulih Sendiri Setelah Perintah HP Tidak Pasti

Tanggal: 2026-12-27
Status: diterima (mengubah sebagian [ADR-0084](0084-plug-and-play-otomatis-windows-connector.md))

## Konteks

Perintah HP dari agent bisa berakhir tidak pasti: HP mungkin sudah bergerak, tetapi hasilnya tidak sampai ke website. Aturan lama berhenti total sampai operator memeriksa, supaya satu ketukan tidak dijalankan dua kali. Akibatnya terlalu besar:

- Di server, satu perintah berstatus `unknown` menahan semua perintah berikutnya dari PC itu tanpa batas waktu. Tidak ada tombol atau kode yang mengakhirinya.
- Di PC, berkas `native-host.lock` yang tertinggal menghentikan kontrol agent, upload terjadwal, laporan status, **dan** pembaruan aplikasi. Satu-satunya jalan keluar adalah menghapus berkas secara manual.
- Pemicunya biasa saja: website dirilis ulang tepat saat hasil dikirim, atau listrik PC mati.
- Website yang tidak menjawab sesaat juga menghentikan sesi, sehingga upload di HP lain ikut terpotong.

## Keputusan

Yang tidak pasti tetap **tidak pernah diulang**. Yang berubah adalah berapa lama ia menahan yang lain.

1. **Batasnya masa berlaku perintah.** Satu perintah berlaku paling lama dua menit, dan aplikasi PC menghentikannya saat itu juga. Setelahnya server mencatatnya `unknown` lalu melanjutkan antrean. Kunci di PC dilepas aplikasi sendiri setelah 150 detik.
2. **Hasil dikirim ulang, bukan aksinya.** Bila website sedang restart, aplikasi mengirim hasil yang sama setiap 2 detik selama perintah berlaku. Server menyimpan hasil pertama.
3. **Website tidak menjawab bukan alasan membongkar sesi.** Selama belum ada yang dikirim ke HP, aplikasi mencoba lagi setiap 5 detik. Sesi baru dibuat setelah sekitar 30 detik, dan tidak selama ada upload berjalan.
4. **Upload yang berjalan diselesaikan dulu** sebelum sesi dibuat ulang.
5. **Perintah basi dibuang.** Perintah yang belum diambil PC dalam 100 detik dibatalkan, dan perintah yang pemanggilnya berhenti menunggu ditarik kembali. Ketukan terlambat bisa mengenai layar yang salah.
6. **Agent diberi tahu keadaannya:** "did not carry out" berarti aman dikirim ulang; "may or may not" berarti lihat layar dulu.

## Konsekuensi

- Setelah kejadian tidak pasti, HP menunggu paling lama sekitar 2,5 menit sebelum dipakai lagi. Upload yang jatuh tempo di sela itu mundur sebentar.
- Aplikasi tidak menekan apa pun untuk "membereskan" layar. Upload terjadwal selalu membuka aplikasinya dari awal, dan agent wajib melihat layar.
- Tidak ada perubahan database. Bagian server berlaku saat website dirilis; bagian PC ikut pembaruan otomatis.
- PC yang saat ini sudah terkunci memakai versi lama tidak bisa memperbarui dirinya, jadi tetap perlu dibantu sekali secara manual.
