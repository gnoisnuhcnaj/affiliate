# 01 — Pindahkan klien ke lib/engines dan ganti tipenya

**What to build:** `lib/postnify.ts` pindah ke `lib/engines/postnify.ts`, dan nama tipe yang
berbentuk vendor diganti menjadi vendor-netral: `PostnifyClient` → `EngineClient`,
`PostnifyIntegration` → `EngineAccount`, `PostnifyPostState` → `EnginePostState`,
`PostnifyError` → `EngineError`. `lib/engines/types.ts` jadi satu-satunya tempat kontrak ini hidup.

Badanya: nama "postnify" bocor ke tipe dan modul yang semua orang baca, padahal ADR-0022 sudah
menetapkan PostNify hanya satu dari tiga kelas mesin. Nama vendor di sini adalah technical debt
yang belum pernah dieksekusi.

**Blocked by:** —

**Status:** superseded (2026-12-24) — ADR-0035/0036, nama jadi automate-tools

- [ ] `git mv lib/postnify.ts lib/engines/postnify.ts`; badan fungsi tidak berubah sama sekali
- [ ] `lib/engines/types.ts` memegang `EngineClient`, `EngineAccount`, `EngineSubmitInput`,
      `EngineSubmitResult`, `EnginePostState`, `EngineError`
- [ ] Sembilan konsumen di-point ulang dalam commit yang sama (tanpa shim): 3 route
      auto-schedule, route sync, `lib/workspace-server.ts`, `lib/auto-schedule.ts`,
      `lib/account-connection.ts`, `app/api/accounts/[id]/postnify/route.ts` lewat ui-nya
- [ ] `EngineError` membawa `retryable` persis seperti sebelumnya — jalur retry antrean
      membedakannya, dan menyatukannya akan membuat retry sia-sia atau meninggalkan pekerjaan
      yang bisa dipulihkan
- [ ] `tests/postnify.test.ts` hijau **tanpa perubahan assertion** — kalau assertion perlu diubah,
      itu tanda pemindaiannya salah, bukan testnya salah

## Comments

- 2026-12-24: klien ada di `lib/automate-tools/` dengan tipe netral vendor. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
