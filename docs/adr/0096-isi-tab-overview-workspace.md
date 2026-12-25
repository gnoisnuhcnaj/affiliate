# ADR-0096: Isi tab Overview di Workspace

Tanggal: 2026-12-25
Status: diterima (melengkapi ADR-0028 dan ADR-0030)

## Konteks

Tab Overview adalah tab pertama yang terbuka di Workspace, tetapi isinya hanya "Segera hadir"
sejak ADR-0028. Untuk tahu apa yang kurang dari satu Content, operator harus membuka Auto
Schedule dan membaca lima baris platform satu per satu.

## Keputusan

Overview hanya untuk dibaca dan berisi tiga bagian, berurutan:

1. **Perlu dikerjakan** — yang masih kurang untuk Content ini. Tiap baris membuka tab tempat
   pekerjaan itu dilakukan. Masalah (gagal, jadwal terlewat, perlu dicek) selalu di atas.
2. **Platform** — keadaan lima platform. Baris yang sudah tayang membuka postingannya.
3. **Performa** — jumlah metrik terakhir dari semua Unggahan Content ini.

Aturannya ada di `lib/workspace-overview.ts` sebagai fungsi murni dan memakai data yang sama
dengan tab Auto Schedule, supaya keduanya tidak bisa berbeda jawaban.

- Persiapan (akun, produk, caption, link) hanya diminta selama masih ada platform yang belum
  tayang. Content yang sudah selesai tidak ditagih lagi.
- Platform tanpa akun tidak dihitung sebagai pekerjaan bila akun konten sudah dipilih.
- Keranjang TikTok hanya diminta bila akunnya sudah bisa memakai keranjang.
- Metrik dijumlahkan per nama yang sama. `views` dan `reach` tidak digabung karena artinya
  berbeda, dan waktu ukur yang ditampilkan adalah yang paling lama.
- Performa dibaca lewat `GET /api/uploaded/performance`, dengan izin halaman **Uploaded**.
  Anggota tanpa izin itu tidak melihat bagian Performa sama sekali.

## Konsekuensi

- Pertanyaan ADR-0030, "Content mana yang belum selesai?", masih belum terjawab sekali klik:
  Overview menjawab untuk satu Content, bukan seluruh library.
- Angka tidak diukur ulang saat tab dibuka. Pengukuran tetap dari halaman Uploaded.
