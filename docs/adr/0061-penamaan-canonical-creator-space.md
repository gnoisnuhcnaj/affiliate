# ADR-0061 — Penamaan canonical Creator Space

Tanggal: 2026-10-25
Status: Implementasi lokal; belum deploy

## Context

Nama fitur adalah Creator Space, orang/akun/kiriman memakai Creator, sedangkan Freelance tetap kategori status kerja. Rename harus mempertahankan sesi, data, receipt unread dan client lama.

## Keputusan

- Modul UI dan library memakai creator-space-* untuk workspace/discussion/review/import, creator-portal-* untuk autentikasi/profil portal. Simbol schema TypeScript memakai creatorPortalProfiles/creatorSpace*, tanpa mengganti nama fisik pgTable atau kolom SQL.
- Client memakai `/api/creator-space/submissions`, `/api/creator-space/auth/*`, `/api/creator-space/brands`, `/api/creator-space/events`, `/api/creator-space/review/*`, dan `/api/creator-space/profiles/*`. `/api/creators` tetap registry orang, bukan akun portal.
- Canonical route adapter memakai handler legacy yang sama untuk auth, origin, validasi dan mutasi. Response JSON canonical mengganti freelancerProfileId/Name/Code/Number dan freelancers menjadi creatorProfileId/Name/Code/Number dan creatorProfiles; nested follower kind freelancer diproyeksikan creator. Legacy routes mempertahankan DTO lama, tidak redirect POST dan tidak memutasi dua kali. SSE pass-through tidak dibuffer atau ditransformasikan.
- Modul business/storage tertentu masih mengembalikan LegacyCreatorSpaceSubmissionView sebelum adapter. Ini compatibility boundary eksplisit, bukan rename kontrak diam-diam. Model UI canonical memakai CreatorSpaceSubmissionView.
- Wire/storage values dipertahankan: cookie freelance_session, prefix token freelance, domain HMAC freelancer:v1, authorKind freelancer, authorKey/viewerKey freelancer:<id>, SQL freelance_*/freelancer_* dan sequence/lock keys. Kode FR tetap stabil. IAM realm creator tidak berubah. Renaming physical storage/wire tidak diperlukan untuk penamaan fitur dan dapat memutus data/sesi.
- Proxy canonical portal exemptions dibatasi auth/brands/events/submissions; review/profiles tetap staff-protected. Semua handler melakukan fresh auth/role/owner gates seperti sebelumnya. Aliases page/grants lama tetap kompatibel.
- EmploymentStatus freelance dan label status kerja Freelance tetap. Migration SQL, snapshot dan ADR historis tidak ditulis ulang.

## Konsekuensi dan verifikasi

Tidak ada migration database baru untuk rename simbol. Uji adapter mempertahankan status/header/cookie dan SSE, legacy/canonical list tetap owner-scoped. Seluruh client/import/source tests disinkronkan; build mencakup route lama+baru. Test lokal dan fixture bukan bukti deployment, refresh nyata provider, atau reverse proxy produksi. Tidak ada commit/push/deploy sebagai bagian rename ini.
