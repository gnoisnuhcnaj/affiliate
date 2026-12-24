# 02 — Normalkan status engine di seam

**What to build:** `EnginePostState.state` menjadi tipe tertutup
`'queued' | 'published' | 'failed' | 'unknown'`, dipetakan **di provider**. Konstanta
`ENGINE_PUBLISHED`/`ENGINE_QUEUED` dihapus; `lib/publication-reconcile.ts` dan
`lib/auto-schedule.ts` membandingkan union itu, bukan string vendor.

Alasannya: `'PUBLISHED'` saat ini dibandingkan di empat tempat. Provider #2 akan butuh empat edit
terkoordinasi, bukan satu file — persis kebocoran yang ADR-0022 predicts untuk kasus ini.

**Status:** superseded (2026-12-24) — ADR-0035/0036, nama jadi automate-tools

- [ ] Mapping di `lib/engines/postnify.ts`: `PUBLISHED`→`published`, `QUEUE`→`queued`,
      `FAILED`/`ERROR`→`failed`
- [ ] **State tak dikenal → `'unknown'`** — bukan `published` (menulis Unggahan dengan URL yang
      tidak dimiliki), bukan `failed` (mengundang retry atas posting yang mungkin sudah tayang)
- [ ] `syncRows` hanya menyelesaikan ke `completed` pada `status === 'published' && releaseUrl`
- [ ] `lib/publication-reconcile.ts` memakai union yang sama
- [ ] Test: state tak dikenal **membiarkan baris di `progress`** — ini alur Threads yang sudah
      bekerja, dan assertion paling berharga di seluruh perubahan ini
- [ ] **Verifikasi manual: approve satu baris Threads nyata end-to-end** setelah commit ini,
      sebelum lanjut ke tiket berikutnya

## Kenapa tiket ini berdiri sendiri

Kalau mapping-nya salah, baris **terjebak di `progress` selamanya tanpa error** — operator
melihat "in flight" dan tidak ada apa-apa lagi, perbaikannya edit DB manual. Tidak ada yang gagal
dengan keras. Karena itu jangan digabung dengan refactor lain, dan `git bisect` harus bisa
mengisolasinya.

## Comments

- 2026-12-24: `AutomateToolPostStatus` tertutup, status asing menjadi `unknown`. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
