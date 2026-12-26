# ADR-0099: Performa konten dibandingkan di umur yang sama, per akun

Tanggal: 2026-12-26
Status: diterima (melengkapi ADR-0096)

## Konteks

Halaman Uploaded punya semua angka, tetapi satu baris per Unggahan dengan 24 kolom. Pertanyaan
"konten ini bagus di platform mana?" tidak terjawab. Membandingkan angka mentah juga menipu:
postingan dua minggu selalu tampak lebih bagus dari postingan kemarin, dan 1.000 views berarti
beda di akun besar dan akun baru.

## Keputusan

Uploaded punya tampilan kedua, **Performa**: satu baris per Content, satu kolom per platform,
memakai filter halaman yang sama.

- Angka setiap Unggahan diambil di umur **1, 3, 7, dan 30 hari**, dari pengukuran terdekat
  (toleransi 12 jam, 1, 2, dan 5 hari). Tanpa pengukuran di sekitar umur itu, tidak ada angka.
- **Biasanya** = nilai tengah (median) dari maksimal 20 postingan terdekat milik **akun dan platform
  yang sama di umur yang sama**. Median, supaya satu postingan viral tidak menggeser ukuran.
- Tanda **↑** muncul mulai 1,5 kali biasanya, **↓** mulai dua pertiga ke bawah. Yang di antaranya
  tidak diberi tanda supaya yang menonjol terlihat.
- Kurang dari 3 pembanding = belum dinilai. Angkanya tetap tampil dengan alasannya.
- Entri manual sales tidak dihitung sebagai pengukuran, karena ikut menyalin views lama.

Perhitungannya fungsi murni di `lib/performance.ts`; server hanya meringkas riwayat 180 hari lewat
`GET /api/uploaded/performance/checkpoints`, dengan izin halaman Uploaded.

Supaya umur 30 hari punya angka, HP kantor kini membaca TikTok, Instagram, dan Shopee sekali sehari
setelah minggu pertama sampai hari ke-32 (sebelumnya berhenti di hari ke-7).

## Konsekuensi

- Akun baru belum punya tanda sampai ada minimal 4 postingan terukur di umur yang sama.
- Postingan lama tidak punya angka hari ke-1 dan ke-3 karena waktu itu belum diukur; tidak diisi
  dengan perkiraan.
- Akun TikTok berstatus *Upload Saja* tetap tidak dibaca otomatis dari HP (keputusan sebelumnya),
  jadi kolomnya "Belum ada" kecuali di-sync manual.
- Facebook dan Threads belum punya pembacaan otomatis dari HP.
