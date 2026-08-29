# 01 — Fondasi Registry Akun (enkripsi + API + history)

**What to build:** Registry Akun bekerja lewat API: tabel `accounts` punya kolom baru (platform,
email, password terenkripsi, persona, PIC, handledBy, archivedAt) plus tabel `account_history`;
endpoint list/create/edit/archive/restore/reveal hidup di `/api/accounts`; setiap PATCH menulis
Riwayat Akun per field yang berubah (password lama & baru tersimpan terenkripsi); reveal
menuntut `revealedBy` dan mencatatnya ke activity log; mesin assignment agent hanya memilih
akun ber-dailyLimit. Tabel/endpoint lama belum disentuh — dunia lama tetap jalan (langkah
expand dari ADR-0009).

**Blocked by:** None — can start immediately

**Status:** resolved (2026-08-30)

- [x] Kolom baru ada di schema + migration generated; baris lama dapat default aman
      (platform='threads', sisanya null)
- [x] Helper kripto AES-256-GCM murni: roundtrip benar, format `v1:<iv>:<tag>:<ct>`, key salah/
      env kosong → error jelas; unit test
- [x] GET /api/accounts: semua baris + flag hasPassword, TANPA nilai password
- [x] POST create: validasi + tolak duplikat (platform, username) antar baris belum-diarsipkan
      (409); password opsional saat create — bila dikirim, tersimpan terenkripsi
- [x] PATCH: diff server-side → satu baris account_history per field benar-benar berubah;
      perubahan password menyimpan oldValue/newValue terenkripsi; archive/restore tercatat sbg
      perubahan archivedAt
- [x] Archive/restore route: set/hapus archivedAt; restore bentrok unique → 409; tidak ada
      DELETE endpoint
- [x] Reveal route: revealedBy wajib non-kosong (400 bila kosong), balikin password terdekripsi,
      tulis activity log event `account_password_revealed` (accountId, username, revealedBy);
      tanpa CREDENTIALS_SECRET → 503 pesan konfigurasi, bukan plaintext fallback
- [x] requireAuth di semua endpoint baru
- [x] Assignment engine (`lib/api-tasks.ts`) menambah filter dailyLimit NOT NULL; test
      api-tasks membuktikan akun tanpa dailyLimit tidak pernah dipilih
- [x] `.env.example` + catatan key hilang = password tak terbaca; `pnpm exec tsc --noEmit`,
      lint, dan suite test hijau
