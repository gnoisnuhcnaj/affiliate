# Content sebagai entitas aset kanonik baru, koeksis dengan Foto/Koleksi

Tanggal: 2026-08-25
Status: digantikan oleh [ADR-0007](0007-foto-jadi-aset-tunggal.md) (2026-08-26) — entitas `contents`
dihapus, `photos` menjadi satu-satunya library aset.

## Konteks

Fitur Uploaded membutuhkan entitas induk "aset konten siap publikasi" dengan tiga jenis —
single photo, carousel, reel — yang diupload staff ke platform sosial (bukan komentar agent).
Domain sudah punya dua konsep aset: `photos` (foto gallery, bahan komentar agent, dengan
semantik snapshot link produk per ADR-0001) dan `collections` (album foto + template caption
untuk pipa task agent).

Ada tiga jalan:

1. **Unify sekarang**: jadikan satu tabel aset untuk semuanya dan rewrite pipa agent yang
   mengonsumsi photos/collections (tasks, postings, MCP read tools) dalam fitur yang sama.
2. **Tabel `contents` baru** yang berdiri sendiri; Unggahan hanya menunjuk contents; pipa agent
   tak tersentuh.
3. **Pointer polimorfik** dari unggahan ke photos ATAU collections.

Pipa agent adalah fitur produksi yang live di `affiliate.livougroup.com`; unify memaksa rewrite
besar berisiko tinggi di tengah fitur reporting yang sebenarnya mandiri. Sementara itu, secara
semantik foto gallery dan Content memang bukan hal yang sama: foto gallery adalah *bahan*
komentar (boleh legacy, tanpa produk), sedangkan Content adalah *hasil produksi* yang
dipublikasikan utuh.

## Keputusan

1. **Entitas `contents` dibuat sebagai tabel baru** — kanonik untuk aset konten siap publikasi
   (single photo / carousel / reel). Unggahan (`unggahans`) selalu menunjuk contents, tidak
   pernah ke photos/collections.
2. **Koeksis tanpa migrasi**: `photos` dan `collections` tetap milik pipa agent, kode & skemanya
   tidak diubah. Migrasi foto/koleksi lama menjadi Content adalah fitur terpisah di masa depan.
3. Halaman `/content` sementara menampung dua dunia: gallery lama + section Library Content.

## Alternatif yang ditolak

- **Unify langsung**: model paling bersih di ujung, tapi menyentuh tasks/postings/MCP tools —
  blast radius terlalu besar untuk satu fitur; melanggar prinsip tracer bullet repo.
- **Pointer polimorfik** (unggahan → photoId XOR collectionId): kueri jadi bercabang, aturan
  hapus ambigu, dan reel/video tidak punya rumah di kedua tabel lama sama sekali.

## Konsekuensi

- Dua model aset hidup berdampingan sampai migrasi jalan; pembaca future akan melihat "duplikasi
  konsep" antara Foto dan Content — ADR ini alasannya.
- Fitur analitik lintas dunia (misal performa foto-gallery vs konten organik) harus menunggu
  migrasi atau menggabungkan dua sumber di level laporan.
- Saat migrasi kelak terjadi, `contents` adalah target tujuan; skema photos/collections tidak
  perlu dirancang ulang.
