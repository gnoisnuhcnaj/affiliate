---
name: pglite-instance-tak-berbagi-tulisan
description: Dua instance PGlite pada dataDir sama tidak saling melihat tulisan — akar render beku dev lokal (bukan cache Next)
metadata:
  type: project
---

Dua instance PGlite yang membuka `dataDir` sama **tidak saling melihat tulisan** —
terbukti eksperimental 2026-08-30. Tiap instance memegang buffer sendiri sejak dibuka,
tanpa notifikasi lintas-instance.

**Why:** `db/index.ts` meng-cache *promise* `createDb()` di `globalThis`, bukan
instance-nya. Guard itu hanya efektif kalau modul `@/db` dievaluasi tepat sekali. Kalau
Next 16 dev mengevaluasi `@/db` di dua realm (RSC vs route handler), tiap realm membuka
instance sendiri → halaman menyajikan data lama meski DB dan `GET /api/*` segar. `globalThis`
sendiri terbukti shared lintas modul di Node, jadi kegagalannya selalu "modul dievaluasi
ulang", bukan "global tidak shared".

**How to apply:** Kalau menemui render beku di dev lokal setelah mutasi, jangan mulai dari
cache router Next atau cek `lsof` untuk fd `data/pg` dobel — pemeriksaan itu **bukan bukti
aman** (PGlite memetakan datanya sendiri). Mulai dari "apakah ada dua instance?". Bukti
eksperimen + probe konfirmasi ada di `.scratch/dev-stale-render/pglite-instance-probe.md`.
Arah perbaikan: PGlite lewat TCP (`@electric-sql/pglite-socket`) atau Postgres embedded TCP,
supaya multi-realm jadi non-issue. Produksi imun (pool Postgres eksternal).
