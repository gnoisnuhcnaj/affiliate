# 10 — Dua panel: daftar Content dan panel rincian

**What to build:** Halaman Auto Schedule menjadi dua panel yang lebarnya bisa digeser. Panel
kiri menampilkan satu kartu per Content — pratinjau di kiri, status tiap platform tujuan di
kanan — sehingga satu Content yang masih berutang dua platform tampil sebagai satu pekerjaan.
Panel kanan menampilkan ringkasan metrik saat belum ada yang dipilih, dan rincian Content
begitu sebuah kartu diklik. Seluruh halaman tingginya satu layar; yang bergulir adalah isi
kartu, bukan halaman.

**Blocked by:** 08 — Payload antrean terkelompok per Content

**Status:** superseded (2026-12-24) — ADR-0028

- [ ] Komponen resizable shadcn terpasang lewat perintah resmi penambahan komponen, bukan
      dengan menyalin berkas
- [ ] Dua panel terpisah oleh jarak 8px, dengan gagang geser di tengah yang hanya bisa
      digeser — tanpa tombol ciutkan
- [ ] Tinggi halaman dipatok satu layar, dan yang bergulir adalah isi masing-masing kartu
- [ ] Panel memakai border dengan sudut membulat besar; kartu Content di dalamnya tanpa
      border, memakai latar redup dan sudut lebih kecil, sehingga tidak terbaca sebagai kotak
      di dalam kotak
- [ ] Setiap kartu Content menampilkan pratinjau di kiri dan status tiap platform tujuan di
      kanan
- [ ] Pratinjau reel menampilkan bingkai videonya, bukan kartu kosong
- [ ] Panel kanan menampilkan ringkasan metrik saat kosong: jumlah baris per status dan
      sebaran antrean per platform
- [ ] Catatan backlog hanya muncul bila backlog tidak kosong
- [ ] Memilih kartu menggantikan ringkasan dengan rincian Content itu, lengkap dengan tombol
      kembali
- [ ] Ukuran panel tersimpan antar kunjungan
- [ ] Di bawah 768px kedua panel bertumpuk: daftar penuh, lalu memilih Content menggantikan
      tampilan dengan rincian
- [ ] `pnpm test` hijau, dan QC browser di task space `Affiliate-QC` dengan assertion DOM —
      tangkapan layar bukan bukti

## Comments

- 2026-12-24: halaman dua panel digantikan Workspace tiga panel (`components/workspace*.tsx`).
