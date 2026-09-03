---
name: pglite-korupsi-guard-dan-reset
description: Korupsi data/pg — guard lintas-proses mencegah kejadian baru; reset via scripts/reset-local-db.ts, JANGAN restore dari data/app.db
metadata:
  type: project
---

Korupsi `data/pg` pernah terjadi 13x dalam 8 hari (15–22 Agu 2026). Sejak 2026-08-30 ada
`lib/db-lock.ts`: lock advisory lintas-proses berisi PID pemegang, sehingga proses kedua
**ditolak** dengan pesan yang menyebut PID & tujuan pemegang. Ini melengkapi `globalThis`
singleton di `db/index.ts` yang hanya menutupi dua instance dalam SATU proses.

**Why:** dua proses yang membuka satu data dir PGlite merusaknya. Guard menolak membuka
daripada merusak. Lock basi terdeteksi lewat `isPidAlive()` termasuk penanganan zombie
(proses yang sudah keluar tapi belum di-reap masih menjawab `kill(pid, 0)`), supaya restart
cepat setelah kill tidak ikut terblokir.

**How to apply:** reset dengan `pnpm tsx scripts/reset-local-db.ts` — ia menolak jalan selagi
proses lain memegang lock (memindah direktori saat proses menulis = korupsi baru), memindah ke
`data/pg.corrupt-<timestamp>` alih-alih menghapus, dan tidak pernah menimpa yang sudah ada.
Dev server harus dimatikan Ctrl+C dulu (bukan kill -9); saya tidak bisa melakukannya karena
hard-kill dari harness bisa memicu korupsi.

**Jangan** pakai `scripts/restore-from-sqlite-backup.ts` tanpa memeriksa isi `data/app.db`
lebih dulu — backup pernah 2 minggu lebih tua dari skema dan masih memuat tabel yang sudah
dihapus (`collections`, `photos`), sehingga restore membuat keadaan lebih buruk dari reset
bersih. Catatan: cron backup belum terpasang meski skripnya sudah ada.
Forensik: `.scratch/dev-stale-render/pglite-corruption-forensik.md`.
