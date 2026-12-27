# ADR-0102: Nomor Permintaan MCP Bisa Dipakai Ulang

Tanggal: 2026-12-27
Status: diterima (mengubah identitas operasi pada [ADR-0074](0074-dcr-kontrol-langsung-dan-katalog-penuh-mobile-mcp.md))

## Konteks

Setiap perintah HP dari agent disimpan dengan identitas dari sesi client dan nomor permintaan JSON-RPC, supaya permintaan yang dikirim ulang karena jaringan tidak dijalankan dua kali.

Konektor claude.ai memakai sesi yang sama tetapi menghitung nomornya dari awal lagi setelah sambungannya diperbarui, atau saat dua obrolan memakainya bersamaan. Akibatnya di HP asli: perintah yang berbeda ditolak seketika dengan "Native mobile command unavailable" sampai nomornya melewati nomor lama. Perintah yang kebetulan sama persis bisa dijawab dengan hasil lama, tanpa menyentuh HP.

## Keputusan

1. Nomor yang sama dengan **perintah berbeda** adalah permintaan baru dan mendapat operasi sendiri.
2. Nomor dan perintah yang sama **dalam 150 detik** dianggap pengiriman ulang: hasil operasi yang sama dikembalikan, HP tidak disentuh dua kali.
3. **Perintah baca** yang sudah selesai (`mobile_get_*`, `mobile_list_*`, `mobile_take_screenshot`) selalu dijalankan lagi. Membaca dua kali tidak berbahaya, sedangkan gambar lama menyesatkan.
4. Lewat dari 150 detik, perintah yang sama adalah permintaan baru.

## Konsekuensi

- Tidak ada perubahan database atau aplikasi PC; cukup rilis website.
- Bila dua obrolan mengirim ketukan yang sama persis dengan nomor yang sama dalam 150 detik, hanya satu yang dijalankan. Satu HP tetap sebaiknya dipakai satu obrolan.
