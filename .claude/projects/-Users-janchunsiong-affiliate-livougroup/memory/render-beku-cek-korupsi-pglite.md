---
name: render-beku-cek-korupsi-pglite
description: Render beku di dev lokal = gejala korupsi data/pg, bukan cache Next — cek kesehatan DB dulu sebelum utak-atik router.refresh()
metadata:
  type: project
---

Halaman yang menyajikan data lama di dev lokal **bukan** masalah cache router Next.
Terverifikasi 2026-08-30 pada dev server hidup: mutasi lewat route handler
(`PATCH /api/settings/caption`) langsung terlihat di halaman RSC (`/content`), 3/3 percobaan
dengan nilai berbeda. Jadi cuma ada satu instance PGlite dan `globalThis` singleton di
`db/index.ts` bekerja — hipotesis "dua realm / split-brain" terbantahkan.

**Why:** data beku adalah *gejala* korupsi `data/pg`. PGlite gagal bootstrap (`Aborted()`),
lalu Next mempertahankan payload terakhir yang berhasil dirender. Gejalanya menipu karena
hampir semua pemeriksaan lain terlihat segar: `GET /api/*` mengembalikan nilai baru,
`lsof` hanya menunjukkan satu proses, halaman sudah `force-dynamic`.

**How to apply:** kalau render terlihat beku, **mulai dari kesehatan database, bukan cache**.
Salin `data/pg`, buka salinannya, jalankan `SELECT 1` — kalau `Aborted()`, itu korupsi dan
urusannya pemulihan, bukan refresh. Jangan buang waktu ke `router.refresh()` atau mencurigai
Next dulu. Reset: `pnpm tsx scripts/reset-local-db.ts` (fail-safe: menolak jalan selagi
proses lain memegang lock). Produksi imun — pool Postgres eksternal tanpa mirror in-memory.
Detail lengkap: `.scratch/dev-stale-render/`.
