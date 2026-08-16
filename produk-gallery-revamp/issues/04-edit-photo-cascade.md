# 04 — Edit foto lama via cascade produk

Status: ready-for-agent

**What to build:** dialog edit foto berubah dari input bebas menjadi alur cascade yang sama dengan panel upload: pilih brand → produk (autocomplete), link Shopee & TikTok tampil read-only mengikuti produk terpilih, dan PIC tetap bisa diganti lewat autocomplete. Foto-foto lama yang belum terkait produk dapat dikaitkan dari sini — begitu dikaitkan, kedua link terisi otomatis dari produk.

**Blocked by:** 01 (kaitan foto ↔ produk), 02 (komponen autocomplete), 03 (panel upload Sheet — pola cascade yang sama)

- [ ] Dialog edit menampilkan cascade brand → produk dengan autocomplete
- [ ] Link tampil read-only dan mengikuti produk terpilih
- [ ] Mengganti produk memperbarui salinan kedua link di foto
- [ ] PIC bisa diganti lewat autocomplete dengan opsi tambah baru
- [ ] Foto lama tanpa kaitan bisa dikaitkan produk dari dialog edit
- [ ] Verifikasi manual di dev server + lint/build hijau
