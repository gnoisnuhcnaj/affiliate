# ADR-0063 — Edit versi terbaru kiriman Creator

Tanggal: 2026-10-31
Status: Diterima

## Konteks

Menu Edit sebelumnya memakai alur kirim revisi sehingga setiap penggantian link menambah versi. Pengguna memilih agar Edit memperbarui versi terbaru yang sama, termasuk Brand, tanpa membuka pengubahan versi historis.

## Keputusan

- Menu Edit memperbarui Brand terdaftar dan link file Drive pada versi terbaru saja. Status dan nomor versi tetap; optimistic revision counter tetap bertambah untuk menolak request basi.
- Kirim link revisi tetap aksi terpisah: membuat versi berikutnya dan mengembalikan status Need Review. Tombol pada diskusi hanya muncul saat melihat versi terbaru berstatus Revise.
- Versi historis tidak dapat ditargetkan oleh API Edit. Server memilih versi terbaru di dalam transaction dengan lock kiriman; client hanya mengirim expectedRevision.
- Kiriman Approve terkunci bagi Creator. Validasi media, kepemilikan, keaktifan Creator, dan deduplikasi file antar-kiriman tetap berlaku.
- PATCH canonical menerima mode `edit` atau `revise` dan Brand opsional. Mode yang tidak dikirim mempertahankan perilaku append revisi untuk kompatibilitas client lama. UI baru mengirim mode eksplisit.

## Konsekuensi

Edit bukan audit append-only untuk setiap perubahan draft: Brand/link versi terbaru sebelumnya digantikan. Versi sebelum versi terbaru, pesan diskusi, dan keputusan review tidak diubah. Edit pada status Revise tetap Revise; pengiriman revisi dilakukan lewat aksi terpisah.
