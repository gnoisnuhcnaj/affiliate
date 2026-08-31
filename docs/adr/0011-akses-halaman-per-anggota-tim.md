# 0011 — Izin akses halaman per anggota tim

Tanggal: 2026-08-29
Status: diterima

Login per staff (ADR-0010) membedakan **apa yang boleh ditulis** (peran admin > editor >
viewer), tapi semua staff masih melihat semua halaman dashboard. Operator butuh kontrol
sebaliknya pada sisi baca/navigasi: **halaman mana yang boleh dibuka tiap staff** — dan
halaman yang disembunyikan harus benar-benar terkunci di server, bukan sekadar hilang dari
sidebar.

## Keputusan

- **Kolom `team_members.allowed_pages` (jsonb, nullable)**: daftar kunci halaman
  (`lib/pages.ts`) yang boleh dibuka member. **`NULL` = akses penuh** — default semua row
  lama & staff baru, jadi backward compatible dan admin memilih untuk *membatasi*, bukan
  membuka satu per satu. **Array kosong tidak pernah tersimpan**: server menormalkan
  `[]` → `NULL` (`normalizeAllowedPages`) — "bisa login tapi melihat nothing" adalah
  dead-end redirect; cara mematikan seluruh akses adalah mengarsipkan member (status
  inactive, ADR-0010).
- **Kunci halaman = href nav**: `/content`, `/brand-product`, `/uploaded`, `/tracker`,
  `/hunting`, `/accounts`, `/team`. (`/collections` dihapus 2026-08-29 bersamaan dengan
  penghapusan Koleksi — lihat [ADR-0012](0012-task-langsung-ke-content-tanpa-koleksi.md);
  daftar kunci hidup di `lib/pages.ts`, bukan di sini.) **`/` (Overview) dan `/docs` tidak
  diatur** — `/docs` memang publik (proxy exemption), dan Overview dijamin selalu
  terjangkau karena guard me-redirect pelanggar ke `/`. Kebijakan halaman (data + aturan
  murni `canAccessPage`/`normalizeAllowedPages`) tinggal di **`lib/pages.ts`** — file pure
  yang dipakai server (validasi, guard) dan client (sidebar, dialog); `NAV_GROUPS` di
  `components/app-sidebar.tsx` dibangun dari registry itu + peta ikon sehingga tidak ada
  dua daftar halaman.
- **Admin selalu bypass** (`canAccessPage`): pemberi izin tidak bisa mengunci dirinya
  sendiri.
- **Enforcement halaman = guard server per file**: `requirePageAccess(key)`
  (`lib/page-access.ts`) dipanggil di atas tiap `page.tsx` yang diatur (8 halaman).
  Konsisten dengan doktrin ADR-0010 — otorisasi adalah baca DB fresh per request, tidak
  pernah dari token — dan dengan gaya repo: gate eksplisit satu baris, tanpa route group
  baru. Tanpa sesi/member arsip → redirect `/login`; member tanpa izin → redirect `/`.
- **Sidebar memfilter salinan** `NAV_GROUPS` berdasarkan `allowedPages` dari
  `/api/auth/identity` (kolom ikut proyeksi `memberColumns`); grup yang kosong
  disembunyikan. `user === null` (dev fail-open / loading) melihat semuanya.
- **API tetap role-based** (`requireRole`), TIDAK ditambah cek page-key per route: satu
  endpoint umumnya melayani lebih dari satu halaman, jadi pemetaan route→halaman bukan
  relasi 1:1 dan akan menyebar cek ke ~20 file tanpa nilai keamanan tambahan yang berarti.
  Gate halaman sudah mencegah render halaman — dan dengan itu seluruh fetch data halaman
  tersebut. Batasan ini disadari dan didokumentasikan di sini.
- **UI admin**: dialog Anggota Tim menambah blok "Akses Halaman" (hanya human): master
  checkbox "Akses semua halaman" (default; menyimpan `null`) + saat dimatikan, checkbox
  per halaman per grup; simpan diblokir ("Pilih minimal satu halaman.") bila nol halaman.
  Field dikirim untuk POST/PATCH `/api/team*` dan diabaikan server untuk agent.

## Out of scope

- Cek page-key di API routes (lihat di atas) — otorisasi API tetap hierarki peran.
- `GET /api/team` tetap mengembalikan daftar member (nama/peran/allowedPages) untuk semua
  staff yang login — tidak berubah dari ADR-0010 (passwordHash tetap tak pernah terekspos).

## Konsekuensi

- Halaman nav baru **wajib** didaftarkan di `PAGE_GROUPS` (`lib/pages.ts`) + dipanggil
  `requirePageAccess` di `page.tsx`-nya + diberi ikon di `NAV_ICONS`
  (`components/app-sidebar.tsx`) — kalau tidak, halaman itu tidak diatur (selalu terbuka).
- +1 DB read kecil per render halaman teratur (proyeksi satu baris, sama seperti
  `requireRole` pada mutasi).
- Menonaktifkan "Akses semua halaman" lalu menyimpan tanpa memilih apa pun ditolak UI —
  normalisasi server tetap sebagai backstop.
