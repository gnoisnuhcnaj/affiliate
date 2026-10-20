# Session Auth opaque dan migrasi opt-in

Tanggal: 2026-10-18
Status: implementasi lokal dalam verifikasi; aktivasi produksi belum disetujui/terverifikasi
Terkait: ADR-0010, ADR-0011, ADR-0016, ADR-0047

Update 2026-10-20: owner fresh-start Supabase berhasil login/logout/login ulang menurut konfirmasi user. Kewajiban MFA di bawah digantikan ADR-0050; workflow migrasi per-orang dan bootstrap existing-owner digantikan pengelolaan akun native ADR-0051. Detail session/IAM/no-downgrade tetap berlaku. Bukti login tidak menggantikan verifikasi refresh/recovery/backup/SSO.

## Keputusan

Release pertama menggunakan Supabase password API melalui SDK resmi server-only, dengan session aplikasi opaque di database. Ini shared identity dengan session per aplikasi, bukan SSO lintas website. Username/password tetap menjadi input login; email nyata di-resolve server dari identity yang dipetakan eksplisit. Tidak memakai OAuth beta atau merotasi signing key.

Schema private `iam` menyimpan identities, memberships, app grants, principal mappings, sessions, provisioning operations, MFA challenges, login limits dan audit tanpa secret. Migration 0056–0058 additive dan tidak memigrasikan akun existing. ID staff/Creator dan relasi bisnis tidak berubah. `PUBLIC`, anon/authenticated/service_role tidak diberi akses ke schema/tables IAM; backend saat ini masih menggunakan credential DB existing dan least-privilege deployment tetap perlu diverifikasi. Backend kedua tidak otomatis boleh membaca/menulis IAM atau semua data bisnis.

## Internal transport dan canonical issuer — 2026-10-19

Backend dapat menggunakan `SUPABASE_AUTH_INTERNAL_URL` origin Kong port8000 dengan `SUPABASE_AUTH_INTERNAL_HOST` exact Docker alias allowlist. `SUPABASE_AUTH_URL` tetap canonical HTTPS dan issuer `${url}/auth/v1`; tidak berubah karena network internal. Host bukan input request, tidak boleh IP/loopback/public FQDN/metadata, URL bukan path/query/credential. Attachment network/DNS privat tetap tanggung jawab deployment. SDK hanya mengirim ke origin transport/path Auth yang dikonfigurasi, tanpa redirect/fallback publik; key administrative tetap server-only. Password, refresh, user, logout, provisioning serta MFA memakai transport yang sama. Tidak mengubah schema/cookie/identity mappings/signing keys. Tests mocked tidak membuktikan reachability/issuer aktual VPS; verifikasi sebelum enrollment.

## Session authority dan downgrade

- Never-enrolled principal masih memakai login/cookie HMAC existing. Kehadiran mapping IAM, termasuk pending/uncertain/failed/inactive, menutup jalur scrypt dan cookie legacy untuk principal itu, terlepas AUTH_PROVIDER. Mengubah flag ke legacy tidak menjadi rollback kredensial migrated.
- Migrated browser menerima random256bit `sb1_` cookie host-only, HttpOnly, Secure produksi, SameSite Lax. Cookie menyimpan bukan JWT/refresh token. DB hanya menyimpan SHA256 cookie; app lifetime7hari dan namespace staff/creator existing berbeda.
- Provider credentials tersimpan AES-GCM melalui helper CREDENTIALS_SECRET existing, di dalam envelope terikat token hash/mapping/identity/issuer/realm/company/app. Jangan rotate secret existing tanpa migrasi ciphertext dan secure backup. Purpose-specific key separation lanjutan perlu rencana ops; ciphertext tidak boleh dipertukarkan antar session atau registry.
- Setiap server gate memeriksa session aktif/revision/current app grant/local status, ditambah role/page/capability/owner lokal. GET kini tidak signature-only. Proxy menerima bentuk opaque hanya untuk routing; fresh server gate adalah authority, termasuk app layout. Creator ownership dan SSE authorization ulang dipertahankan.
- Provider user lookup mengonfirmasi identity, bukan bukti immediate revocation auth.sessions. Local revoke/reset/grant authority diperiksa fresh; external logout bisa tetap memiliki valid JWT sampai expiry. Jangan menjanjikan global provider logout langsung menutup semua app jika belum ada app revision revoke. Next shared-app integration harus memastikan semua app memeriksa central state.

## Refresh dan logout

CAS lease+version menserialisasi refresh lintas worker tanpa DB transaction terbuka selama network. Caller concurrent gagal tertutup sementara; tidak mencabut session pemegang lease. Lease abandoned dianggap uncertain dan session dicabut, bukan retry refresh token. Remote rotation+DB commit tidak atomic: crash/timeout memerlukan login ulang. SDK retry refresh network/5xx/429 dimatikan melalui bounded transport, redirect ditolak/no-store/10detik per request. Body/operation bounds dan behavior GoTrue installed version tetap membutuhkan integration tests.

Logout mencabut row lokal dahulu dan menghapus cookie, lalu mencoba provider logout scope local. Kegagalan upstream tidak memulihkan akses lokal. Reset memajukan identity revision sebelum API remote; timeout menjadi uncertain dan tidak fallback. Archive/perubahan izin lokal mencabut session mapped agar reactivation tidak membangkitkan cookie lama. Credential edits migrated diblokir pada workflow legacy/CLI; gunakan operasi Auth eksplisit.

## Provisioning, owner, MFA

Admin app bukan company owner otomatis. Satu first-owner bootstrap membutuhkan admin legacy aktif + AUTH_OWNER_BOOTSTRAP_TOKEN terpisah dan reservasi company baru. Setelah reservasi, session legacy owner tidak lagi berlaku; uji recovery sebelum menjalankan ini pada admin produksi. Tidak ada bulkreset atau adopsi berdasar email.

Provisioning membutuhkan company owner+app admin, email nyata dengan attestation kontrol email, password baru12–256karakter. `email_confirm=true` adalah assertion operator setelah verifikasi kontrol, bukan bukti yang diperoleh dari format email. SDK admin.createUser tidak mengirim confirmation mail; invitation/recovery SMTP belum dianggap siap. Remote create tidak atomic dengan app transaction: operasi pending/uncertain disimpan, UUID remote diketahui dicatat, tidak blind retry/delete/adopt. Rekonsiliasi melakukan privileged getUserById UUID eksplisit dan cocokkan server-written provisioning_operation+email; email saja tidak cukup. Bootstrap reconciliation operator-secret endpoint memerlukan bukti operasi first-owner dan belum ada owner, tidak menerbitkan session normal. Belum ada pemulihan otomatis bila request pasti tidak menciptakan remote user tetapi hasil uncertain; operator perlu prosedur terverifikasi, jangan hapus marker secara ad hoc.

Admin migrated wajib TOTP MFA. Password valid hanya menghasilkan challenge encrypted5menit terikat mapping/revision, bukan app session. Verifikasi challenge sekali pakai dengan6digit, UUID cocok dan AAL2 dari SDK; app session privileged memerlukan assurance AAL2. Salah kode memerlukan password login baru. Login editor yang kemudian dipromosikan admin tidak memperoleh privilege tanpa MFA karena sessions dicabut dan runtime menolak AAL1 admin. MFA enrollment/cancel/factor-limit/recovery masih membutuhkan real integration dan dedicated recovery policy. Jangan mengklaim production-ready sebelum diuji.

## Abuse dan request boundaries

Same-origin browser login/logout/MFA/provision/reset/reconcile; callback redirect relative allowlist, backslash/control/protocol-relative ditolak. DB-backed username+realm attempts8/15menit lintas worker, hashed keys; arbitrary forwarded IP tidak dipercaya. Edge source/global rate limits, request-body limits, cleanup interval, audit retention dan account-lockout UX perlu operational testing. Username buckets saja tidak menyelesaikan randomusername floods.

## Gates sebelum produksi

Full tests/TypeScript/lint/build dan Affiliate-QC UI; SDK+real GoTrue/Postgres login/MFA/refresh/logout/reset/uncertain reconciliation, distinct staff/creator browser sessions dan app revoke, backup schema Auth+app/secure key recovery/restore, SMTP bila digunakan, routing Studio/REST/RLS/DB privileges, first-owner recovery. Isolated target dan approved real test identities belum tersedia. Jangan menggunakan produksi untuk fixtures.

Push/deploy memerlukan exact reviewed release scope dan backup; tree berisi fitur existing yang belum di-commit, jangan git add seluruh tree tanpa review. Rollback kode tidak boleh menyalakan scrypt migrated; preserve IAM tables/revocations dan gunakan failclosed recovery build. Tidak drop IAM migration/rollback database secara destruktif.
