# 06 — Caption agent siap-copy (pre-render fresh)

Status: ready-for-agent

**What to build:** payload task agent memuat caption yang sudah jadi: template koleksi dengan placeholder link tersubstitusi oleh link Shopee foto pertama, dirender fresh pada setiap fetch sehingga agent selalu mendapat template dan link terbaru dan tinggal copy — tanpa merangkai sendiri. Field template lama tetap dikirim untuk kompatibilitas. Foto dengan link produk baru memakai itu; foto lama jatuh ke link kolom lama (fallback), dan koleksi tanpa foto tetap menghasilkan payload yang aman. Kontrak di dokumen brief agent diperbarui mengikuti perilaku caption baru. Perilaku substitusi dan fallback teruji otomatis di seam payload agent.

**Blocked by:** 01 (kaitan foto ↔ produk)

- [ ] Payload task memuat caption jadi dengan link Shopee tersubstitusi
- [ ] Foto tanpa link produk baru memakai fallback link lama
- [ ] Template lama tetap ada di payload; foto tanpa produk tidak merusak payload
- [ ] Caption selalu fresh per fetch (tidak ada cache)
- [ ] Dokumen brief agent ter-update (agent tinggal copy caption)
- [ ] Tes payload baru hijau (preseden tes payload yang sudah ada)
