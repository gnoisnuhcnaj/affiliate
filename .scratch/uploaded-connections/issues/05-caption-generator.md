# 05 — Auto-generate caption multi-produk dengan link efektif

**What to build:** Field Caption di dialog Unggahan punya tombol **Generate**: membuat teks caption dari produk terpilih — header brand + bullet per produk `Nama — Shopee {link} | TikTok {link}`. Link diambil LIVE per produk (Link Affiliate aktif, fallback Link Produk Langsung); link yang tidak ada di-skip dan muncul warning toast. Hasil mengisi textarea dan tetap editable.

**Blocked by:** 02 — butuh daftar produk terpilih pada unggahan.

**Status:** ready-for-agent

- [ ] Fungsi murni generator: N produk → N bullet deterministik; link parsial di-skip tanpa error
- [ ] Tombol Generate hanya aktif bila ada ≥1 produk terpilih (setelah itu caption bebas diedit)
- [ ] Warning toast ketika ada produk dengan link yang hilang
- [ ] Unit test: multi-produk, link kosong sebagian/semua, output stabil
