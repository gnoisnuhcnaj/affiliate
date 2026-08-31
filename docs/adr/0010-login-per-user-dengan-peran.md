# 0010 — Login per user dengan peran Admin/Editor/Viewer

Tanggal: 2026-08-28
Status: diterima

Satu password bersama (`DASHBOARD_PASSWORD` + cookie HMAC `dash_session`) diganti **login
per anggota tim**: tiap human punya username + password sendiri yang dibuatkan admin
(tanpa self-registration/email), dan setiap anggota membawa **peran** yang menentukan hak
akses: **Admin** (semua + kelola staff) > **Editor** (semua CRUD data) > **Viewer**
(read-only). Login juga sekaligus jadi identitas — langkah "Kamu siapa?" dan cookie
atribusi `dash_member` tidak lagi dipakai oleh alur login (kolom tetap ada untuk validasi
PIC di unggahan).

## Keputusan

- **Kredensial di `team_members`** (bukan tabel user terpisah): kolom `username` (unique,
  nullable — NULL untuk agent & anggota legacy tanpa login), `password_hash` (nullable),
  `role` (`admin|editor|viewer`, NOT NULL default `viewer`). Agent tidak boleh punya login
  (ditolak validator). Username ternormalisasi lowercase, charset `[a-z0-9._-]{3,20}`;
  password min 8 karakter.
- **Hash = scrypt** (`node:crypto`, format `scrypt$N$r$p$<saltHex>$<hashHex>`,
  `timingSafeEqual`) — tanpa dependency baru. Tidak pernah ada endpoint yang mengembalikan
  `passwordHash`: semua query daftar tim memakai proyeksi kolom eksplisit.
- **Session token v2** `<memberId>.<expiresAtMs>.<hexHmac(memberId.expiry)>` disalin ke
  cookie `dash_session` (httpOnly). Diverifikasi identik di dua tempat yang harus selalu
  disinkronkan: `lib/dashboard-auth.ts` (node:crypto) dan `proxy.ts` (WebCrypto). Token
  legacy 2-bagian ditolak → semua session lama invalid saat deploy (diterima: 3-5 user
  login ulang).
- **Secret fallback**: `SESSION_SECRET ?? DASHBOARD_PASSWORD` — deploy lama yang masih
  menyet `DASHBOARD_PASSWORD` tetap jalan; deploy baru cukup set `SESSION_SECRET`.
  Kalau dua-duanya kosong: **fail-open mode dev** — tanpa login, semua request dianggap
  admin sintetis, warning keras di log server dan banner di halaman login.
- **Role dibaca dari DB per-request**, tidak pernah disimpan di token: demosi/arsip
  langsung efektif untuk semua operasi tulis. `proxy.ts` tetap DB-free (auth saja);
  pengecekan peran terjadi di `requireRole(minimum)` (`lib/api-auth-middleware.ts`) untuk
  semua mutasi, berjenjang: `viewer(0) < editor(1) < admin(2)`. GET tetap pakai
  `requireAuth()` (auth saja, tanpa hit DB per baca).
- **Revocation latency untuk baca**: member yang diarsipkan tetap lolos proxy sampai token
  kadaluarsa, tapi `GET /api/auth/identity` mengembalikan 401 untuk member inactive →
  sidebar (`useCurrentUser`) melempar browser ke `/login` pada load berikutnya. Semua
  tulisan sudah tertahan oleh `requireRole`.
- **Bootstrap tanpa self-registration**: script `pnpm staff:create` (direct-DB, PGlite
  lokal — dev server harus mati — atau `DATABASE_URL` produksi) membuat anggota pertama.
  Urutan deploy produksi: set `SESSION_SECRET` → buat admin via `staff:create` → deploy →
  login. Setelah itu pengelolaan staff lewat UI halaman Tim (admin-only) atau PATCH
  `/api/team/[id]`.
- **Gate scope**: halaman dashboard + semua API dashboard. Endpoint agent Hermes tetap
  bearer `AGENT_API_KEY` dan tidak menyentuh mekanisme ini; `/login`, `/api/auth`,
  `/photos`, `/videos`, `/docs` tetap publik.
- **UI**: form login satu langkah (username + password); sidebar menampilkan nama + peran
  (display-only, logout tetap di header); panel Tim menambah kolom Username & Peran dan
  menyembunyikan seluruh kontrol tulis untuk non-admin (server tetap menolak dengan 403 —
  UI hanya kenyamanan). Kesalahan login selalu generik "Username atau password salah"
  dengan delay 300ms (timing-safe compare).

## Consequences

- Atribusi "siapa yang membuka password Akun" (ADR-0009) kini bermakna: cookie session
  milik satu orang, bukan satu password bersama. (Pencatatan pengubah per aksi belum
  ditambahkan — menyusul bila perlu.)
- Anggota diarsipkan kehilangan login seketika untuk operasi tulis, dan untuk baca pada
  reload berikutnya. Aktifkan kembali = login bisa dipakai lagi tanpa reset password.
- Mengosongkan username lewat PATCH (`''`) menghapus kredensial anggota (username +
  password hash jadi NULL) — anggota tanpa username tidak bisa login.
- Reset password tidak mematikan session lama yang masih valid (diterima: kill switch
  sesungguhnya adalah arsip member).
- Rate limit hanya delay 300ms per kegagalan — diterima untuk skala 3-5 user di satu VPS.
- `Peran` (hak akses) berbeda dari `Tipe` Anggota Tim (human/agent) — lihat CONTEXT.md.
