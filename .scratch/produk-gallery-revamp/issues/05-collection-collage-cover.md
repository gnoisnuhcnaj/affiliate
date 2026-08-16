# 05 — Cover kolase kartu Koleksi

Status: ready-for-agent

**What to build:** kartu koleksi di halaman daftar menampilkan kolase 9 foto sebagai cover, bukan satu thumbnail. Foto ditampilkan sesuai urutan posisi album dalam grid 9 sel. Jika album berisi lebih dari 9 foto, sel ke-9 menampilkan foto ke-9 dengan efek blur dan overlay teks "+N" (N = jumlah foto sisanya). Jika album berisi kurang dari 9 foto, sel terisi apa adanya dan sisa sel kosong tetap terlihat. Jika album kosong, kartu menampilkan placeholder ikon. Halaman detail koleksi tetap menampilkan grid penuh seperti sekarang — kolase hanya di kartu daftar.

**Blocked by:** None — can start immediately

- [ ] Kartu koleksi menampilkan grid 9 sel sesuai urutan album
- [ ] Lebih dari 9 foto: sel ke-9 blur + overlay "+N" dengan angka yang benar
- [ ] Kurang dari 9 foto: sel kosong terlihat
- [ ] Album kosong: placeholder ikon
- [ ] Halaman detail koleksi tidak berubah
- [ ] Verifikasi visual manual dengan data dummy + lint/build hijau
