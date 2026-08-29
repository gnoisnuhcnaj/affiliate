---
name: batas-hari-wib-day-window
description: Semua batas hari wajib lewat lib/day-window.ts (WIB-pinned) — jangan setHours(0,0,0,0) atau slice(0,10) UTC
metadata:
  type: project
---

`lib/day-window.ts` adalah satu-satunya sumber batas hari: `startOfTodayIso`, `daysAgoIso`,
`businessDayKey`, `businessDateToday`. Semantiknya **WIB (UTC+7) pinned** — batas hari
jatuh di 17:00Z.

**Why:** tim operasionalnya di WIB dan batas hari menentukan reset kuota harian agent.
Empat semantik pernah hidup berdampingan (WIB-pinned, `setHours(0,0,0,0)` server-local,
`slice(0,10)` UTC, day-key server-local) sehingga angka "hari ini" bisa beda hanya karena
timezone mesin. Disatukan 2026-08-30.

**How to apply:** Untuk tanggal baru, pakai helper itu — jangan menulis ulang
`setHours(0, 0, 0, 0)` atau `new Date().toISOString().slice(0, 10)`. Yang kedua itu jebakan
khusus: ia memberi tanggal UTC, jadi salah total untuk rentang 00:00–06:59 WIB (pernah jadi
bug nyata pada default tanggal unggahan dan status "Terjadwal"). Kolom bertipe date-only
seperti `unggahans.uploadedAt` tetap butuh `businessDateToday()`, bukan turunan
`startOfTodayIso`. Test penjaganya: `tests/day-window.test.ts`.
