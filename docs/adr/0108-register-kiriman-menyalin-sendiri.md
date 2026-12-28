# ADR-0108: Register Kiriman Menyalin Media Sendiri

Tanggal: 2026-12-28
Status: diterima; mengubah sebagian ADR-0055 dan ADR-0095

## Konteks

Add to Library meminta admin menekan **Mulai Upload**, menunggu, lalu menekan **Simpan Register**. Sebelum upload selesai, strip slide kosong sehingga carousel terlihat tanpa isi. User meminta tombol itu dihapus, tombol tutup di kanan, hitungan data wajib di tombol simpan, dan dropdown yang tidak selebar kartu.

## Keputusan

1. **Penyalinan dimulai sendiri** saat form dibuka dan statusnya masih kosong, sekali per versi kiriman. Dua tahap di server (salin dulu, daftar kemudian) tidak berubah.
2. **Semua slide langsung tampil** di strip dari gambar kecil Google Drive, lalu preview besar memakai salinan sendiri begitu siap. Urutan slide mengikuti kiriman dan tidak bisa digeser di sini.
3. **Simpan tidak menunggu klik kedua.** Bila ditekan saat penyalinan berjalan, form menunggu lalu menyimpan. Form masih bisa ditutup selama menunggu, dan penyimpanan itu batal.
4. **Yang gagal tidak diulang diam-diam.** Ada tombol Coba Lagi, dan menekan simpan juga mencobanya sekali lagi. Hasil yang tidak pasti tetap harus diperiksa.
5. **Tombol simpan bernama Simpan ke Library**, atau Simpan & Jadwalkan bila memakai jadwal. Hitungan data wajib ada di dalam tombol dan hilang saat lengkap. Media kiriman tidak dihitung karena bukan isian admin.
6. **Tombol tutup di kanan header** untuk semua dialog dan panel samping. Tombol kembali tetap di kiri.
7. **Dropdown selebar isinya** dan rata kanan dengan nilainya. Lebar pemicunya hanya diikuti sampai 11rem.
8. **Isian wajib yang masih kosong berwarna biru.** Pasang kelas `settings-required` pada `Field`; warnanya hilang sendiri setelah terisi. Isian opsional dan otomatis tetap abu-abu, kesalahan tetap merah.

## Konsekuensi

- Membuka form lalu menutupnya meninggalkan salinan di storage, seperti salinan yang ditinggalkan pada ADR-0055. Kiriman yang sama memakai salinan itu lagi.
- Gambar kecil bergantung pada Google Drive. Bila gagal dimuat setelah salinan siap, strip memakai salinan sendiri.
