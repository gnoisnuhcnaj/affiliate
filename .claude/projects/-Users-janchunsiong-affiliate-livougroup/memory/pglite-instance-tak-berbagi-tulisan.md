---
name: pglite-instance-tak-berbagi-tulisan
description: Dua instance PGlite pada dataDir sama tidak saling melihat tulisan — fakta mekanis PGlite (bukan penyebab masalah yang pernah dicurigai)
metadata:
  type: project
---

Dua instance PGlite yang membuka `dataDir` sama **tidak saling melihat tulisan** — terbukti
eksperimental 2026-08-30. Tiap instance memegang buffer sendiri sejak dibuka, tanpa
notifikasi lintas-instance. Ini fakta mekanis PGlite, bukan bug di repo ini.

**Why:** PGlite itu Postgres embedded in-process — tiap instance punya cache sendiri. Fakta
ini pernah membuat saya mencurigai "dua realm → split-brain" sebagai akar render beku, tapi
hipotesis itu **terbantahkan** hari itu juga: diuji pada dev server hidup, mutasi lewat route
handler langsung terlihat di halaman RSC (3/3 percobaan). Jadi `globalThis` singleton di
`db/index.ts` bekerja dan cuma ada satu instance. Render bekunya ternyata gejala korupsi
`data/pg`, bukan dua instance.

**How to apply:** Kalau menemui data tak konsisten, jangan berasumsi ini split-brain —
verifikasi dulu (tulis lewat API, baca lewat halaman). Kalau render beku, lihat memory
`render-beku-cek-korupsi-pglite` — mulai dari kesehatan `data/pg`, bukan cache. Fakta ini
berguna untuk alasan lain: dua *proses* pada satu data dir memang berbahaya, itulah sebabnya
ada `lib/db-lock.ts`. Eksperimen aslinya: `.scratch/dev-stale-render/pglite-instance-probe.md`.
