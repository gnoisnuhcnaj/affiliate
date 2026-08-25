# 06 — Metrik: snapshot, delta, refresh Hermes, input commerce

**What to build:** Lapisan hasil di table /uploaded: kolom metrik latest (views, likes,
comments, shares + commerce sales/klikEtalase/revenue), delta vs pengukuran sebelumnya, dan
waktu update terakhir. Pengukuran engagement dipicu manual — tombol refresh per baris & bulk
menandai Unggahan masuk antrean; Hermes mengambil antrean dan melaporkan angka via endpoint
REST/MCP baru yang generik (sumber-agnostik). Metrik commerce diinput manual dari dashboard
SHO lewat dialog. Riwayat snapshot terlihat di detail sheet. Dokumentasi agent WAJIB sinkron.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Skema snapshot riwayat metrik (jsonb fleksibel per platform + measuredAt) + kolom latest & measuredAt pada Unggahan; insert snapshot = update latest + hitung delta vs snapshot sebelumnya dalam satu operasi servis
- [ ] Kolom table: metrik latest + delta (panah naik/turun) + latest update waktu relatif; kosong rapi sebelum pengukuran pertama
- [ ] Tombol refresh per baris & bulk-select: menandai permintaan pengukuran; indikator status antrean/selesai
- [ ] Endpoint antrean + laporan untuk Hermes (auth AGENT_API_KEY): ambil daftar permintaan, laporkan angka → snapshot tersimpan; ingest generik siap ditukar automation lain
- [ ] docs/openapi.json + tabel tools docs/hermes-agent-brief.md diperbarui (aturan keras repo)
- [ ] Dialog input metrik commerce manual (sales, klikEtalase, revenue) per Unggahan; key jsonb extensible tanpa migration untuk key baru
- [ ] Riwayat snapshot tampil di detail sheet (terbaru dulu)
- [ ] Test servis di seam PGlite: snapshot+latest+delta, antrean & ingest, commerce manual; test parser input agent mengikuti pola api-inputs yang ada
- [ ] QC browser lolos: refresh flow + input commerce + delta tampil (task space Affiliate-QC, tab ditutup semua)
