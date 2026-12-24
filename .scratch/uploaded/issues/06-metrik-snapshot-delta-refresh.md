# 06 — Metrik: snapshot, delta, refresh Hermes, input commerce

**What to build:** Lapisan hasil di table /uploaded: kolom metrik latest (views, likes,
comments, shares + commerce sales/klikEtalase/revenue), delta vs pengukuran sebelumnya, dan
waktu update terakhir. Pengukuran engagement dipicu manual — tombol refresh per baris & bulk
menandai Unggahan masuk antrean; Hermes mengambil antrean dan melaporkan angka via endpoint
REST/MCP baru yang generik (sumber-agnostik). Metrik commerce diinput manual dari dashboard
SHO lewat dialog. Riwayat snapshot terlihat di detail sheet. Dokumentasi agent WAJIB sinkron.

**Blocked by:** 05

**Status:** ready-for-human

- [x] Skema snapshot riwayat metrik (jsonb fleksibel per platform + measuredAt) + kolom latest & measuredAt pada Unggahan; insert snapshot = update latest + hitung delta vs snapshot sebelumnya dalam satu operasi servis (migrasi 0012+0013; `lib/api-unggahan-metrics.ts` — delta hanya untuk key yang sebelumnya numerik)
- [x] Kolom table: metrik latest + delta (panah naik/turun) + latest update waktu relatif; kosong rapi sebelum pengukuran pertama (`components/unggahan-panel.tsx` MetricCell/DeltaChip, `lib/metrics-format.ts`; catatan pindah ke subline Content agar tabel muat)
- [x] Tombol refresh per baris & bulk-select: menandai permintaan pengukuran; indikator status antrean/selesai (checkbox kolom pertama + toolbar "n dipilih"; badge Antre saat refreshStatus=queued)
- [x] Endpoint antrean + laporan untuk Hermes (auth AGENT_API_KEY): ambil daftar permintaan, laporkan angka → snapshot tersimpan; ingest generik siap ditukar automation lain (REST `app/api/agent/unggahan-metrics/{queue,report}` + MCP tools `listUnggahanMetricsQueue`/`reportUnggahanMetrics`, parser shared `lib/api-inputs.ts`)
- [x] docs/openapi.json + tabel tools docs/hermes-agent-brief.md diperbarui (aturan keras repo); tag baru "Metrik unggahan" + bagian siklus polling di brief
- [x] Dialog input metrik commerce manual (sales, klikEtalase, revenue) per Unggahan; key jsonb extensible tanpa migration untuk key baru (`components/commerce-input-dialog.tsx`; merge ke latest engagement lalu snapshot 'manual')
- [x] Riwayat snapshot tampil di detail sheet (terbaru dulu) (`components/metrics-history-dialog.tsx` — dialog History per baris; format sheet penuh ditunda sampai ada detail view)
- [x] Test servis di seam PGlite: snapshot+latest+delta, antrean & ingest, commerce manual; test parser input agent mengikuti pola api-inputs yang ada (tests/unggahan-metrics.test.ts 9 test + tests/mcp-tools.test.ts 2 test siklus MCP)
- [ ] QC browser lolos: refresh flow + input commerce + delta tampil (task space Affiliate-QC, tab ditutup semua)

## Comments

- 2026-12-24: kode selesai; tersisa QC browser dengan object storage aktif.
