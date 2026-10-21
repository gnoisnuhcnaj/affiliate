# Auth Release Checklist

Tanggal: 2026-10-18
Status pada checkpoint awal 2026-10-18 (historis; hasil terkini ada di bagian berikut): **initial production rollout under preparation, live login not yet verified**. On 2026-10-18 the user clarified that the production instance is not used by anyone, declined a separate staging deployment, and waived backup as a prerequisite for this initial release. Preserve all existing data; this is not permission to reset/delete databases, overwrite secrets or claim backup/restore was tested. Release code with legacy login first, then explicitly enroll the approved first real owner and verify actual Auth behavior. Implementasi lokal bukan bukti readiness remote. Referensi keputusan ADR-0047/0048.

## Status terkini — 2026-10-20

- Reset19baris pada11tabel yang disetujui user telah COMMIT melalui SQLguard/checksum. Aplikasi sudah dinyalakan kembali; pendaftaran ownerSupabase baru dilaporkan berhasil. Auth/IAM kosong diverifikasi sebelum reset, bukan berarti kosong setelah owner dibuat. Jangan menjalankan reset ulang.
- ErrorOrigin diperbaiki034d1d2 dan issuer GoTrue dilengkapi operator. Patch password-only2e356df/53af06a sudah di-push dan di-deploy; user mengonfirmasi dashboard Supabase terbuka, logout/protected-page redirect dan login ulang berhasil. Dua exact oldmedia sudah dihapus; HEAD memastikan keduanya tidak ada. Reset/media cleanup selesai, jangan diulang.
- User memilih **tanpa autentikator** (ADR-0050). Patch password-only admin/staff mempertahankan authorization/revocation/rate limit; tidak reset akun atau menghapus faktor. Setelah deploy, gunakan username/password owner yang sama. Uji logout/login ulang, bukan setupulang.
- Local browserfixture password-only blankvalidation/noHTTP, validonerequest/redirectcontent/noMFA, invalidpasswordgenericerror/noredirect lolos. Route/regresi adminAAL1/grantrevocation lolos; fullsuite1294tests/156files, ESLint errorgate, TypeScript dan no-secret productionbuild lolos. Warning broadlocaldata tracing masih ada. Patch password-only sudah dirilis dan login nyata dikonfirmasi user. Cleanup ADR-0051 untuk UI/backend khusus migrasi sudah diimplementasikan lokal; create/reset dipindah ke form Staff/Creator biasa. Belum termasuk rilis tersebut; kode sudah di-commit efb2e54 pada branch cleanup/auth-native-accounts, belum di-push/deploy. Verifikasi lokal terperinci dicatat pada ADR-0051. Catatan MFA wajib dan migrasi akun pada bagian historis di bawah digantikan ADR-0050/0051. Refresh expiry, password reset/recovery, SMTP, backup/restore dan aplikasi kedua belum diklaim lolos.

## Invitation-only — ADR-0053/0054 (local work, not release evidence)

Update2026-10-21 ADR-0054: recipient claim now activates directly without email OTP/SMTP. App ownershipflag remainsfalse and recovery refuses those addresses; upstream provider recovery requires separate policy review. Invitations readiness is independent from AUTH_SELF_SERVICE_ENABLED, which now gates recovery only.1351tests/163files, tsc/lint and no-secret build passed locally; mocked browser claim completes without OTP, original ownership/role/realm/revoke safeguards retained. Not pushed/deployed; paragraph below records the superseded email-verification checkpoint.

User replaced admin-filled identity/password with admin-shared invite link. Recipients supply required first/last names, email and password; provider email verification precedes activation. Staff starts Viewer; Creator stays portal-only. Username is generated/stable, login accepts Username or Email; join date is server-WIB and hidden from dialogs. Admin password entry is replaced by provider recovery. Local implementation remains gated off by `AUTH_SELF_SERVICE_ENABLED=false` until isolated GoTrue/SMTP/template/code acceptance. No email sent, account created or environment changed in production. Existing owner login/identity is preserved. ADR-0051 checkpoints do not prove this new flow.

## Fresh-start decision — 2026-10-19 (historical)

User now requests clearing **all Affiliate application data** and registering a new native Supabase owner, not migrating old accounts. Inventory19rows/11publictables; IAMempty/Authusers0. Reset scope must still be rechecked and concretely approved before destructive commands. Do not wipe sharedAuth/IAM/migrationjournal/volumes/wholebucket/otherprojects. Preserve keys/config. No data deleted at this checkpoint.

Deploy `/setup`+operator-token `/api/setup/owner` **before** reset. New staff reserves inactive/passwordHashNULL, becomes active only after explicit remoteUUID finalization; no legacy session/hash required or issued. Setup refuses any existinghuman/localIAM registry. Uncertain remains blocked and recoverable only via exact operation proof, not blind retry/adoptemail. Existing legacy migration route remains compatible but is not the chosen path. See ADR-0049.

Freshsetup local check:1286tests/155files passed; lint errorgate and build withoutSESSION_SECRET passed, existingtracewarning retained. UI DOMfixture:blank6invalid/noHTTP, validonerequest/header/redirectlogin/secretsclear, uncertainblocksretry/recoveryIDsvisible. All Affiliate-QC tabs closed and fixtureSIGTERM. No actual owner registration/deploy/reset performed by this patch yet; screenshot visual capture not verified.

## Implementasi lokal

- Private IAM migration0056 identities/company/apps/membership/grant/local mapping/sessions/provision audit,0057 MFA challenges,0058 login limits,0059 persistent revocation triggers (update/delete grants, profile/company/app changes). Tidak ada enrollment otomatis atau drop/rename data bisnis.
- SDK resmi server-only password/admin/refresh/getUser/logout/MFA; public key dan admin key dipisahkan; runtime issuer/subject/audience/expiry/AAL binding.
- Opaque hashed cookie, token encrypted envelope, multiworker CAS refresh, uncertainty forces re-login. Local logout/reset/archive/grant revoke tidak menghidupkan cookie lama setelah reactivation.
- Enrolled marker menutup legacy login/cookie termasuk pending/uncertain dan provider rollback. Never-enrolled legacy tetap bekerja.
- Fresh GET/page/API/layout/SSE authorization; local role/page/owner/capability tetap authoritative.
- Explicit company owner first-bootstrap, per-account migration/reset UI, verified-operation reconciliation. Tidak auto-adopt email/nama, blind retry/delete remote, bulkreset atau reusing staff UUID untuk portal creator.
- Admin TOTP login challenge5menit/sekali pakai, AAL2 sebelum privileged app session. MFA lost-factor recovery belum terverifikasi; self-reset owner diblokir untuk mencegah lockout dari uncertain reset.

## Bukti lokal yang ada

- Final local regression: **1260 tests / 152 files passed**, followed by **production build passed** (2026-10-18). TypeScript noEmit and whole-project ESLint error gate (`--quiet`) passed. Build has a warning about the broad local `data` tracing pattern at db/index.ts:41; this is not a clean zero-warning build. Latest targeted Auth/client-boundary run:98 tests/21files passed.
- Additional local hardening: provider request deadline enforced across stalled headers/body even when AbortSignal is ignored; oversized stream cancelled before buffering past1MiB; login JSON stream bounded by8KiB/10seconds. MFA race tests reject grant revocation during provider verification, allow one concurrent submit and reject expired challenges. An async session-creation rejection previously escaped the MFA catch; fixed with awaited session creation. All these targeted cases passed; no provider network requests.
- Full lint awal menemukan1error existing di callback ref review panel. Perbaikan kecil memindahkan inisialisasi request ref ke effect, mempertahankan retry payload di event handler; lint error scoped hilang. Existing warnings tetap perlu dicatat, bukan disembunyikan sebagai zero warnings.
- Browser fixture dengan komponen asli di Affiliate-QC (tanpa database/provider network): blank username/password2aria-invalid, submit tetap enabled; MFA6digit validation; mock verify redirect `/content`; migration email/password/ownership3invalid; explicit submit lalu status provisioned/reset dan password kosong saat reopen.
- Screenshot capture gagal dengan `CdpRequestTimeoutError: Page.captureScreenshot`. Bukti browser adalah DOM/interaksi, **bukan visual screenshot pass**. Semua tab QC ditutup, fixture server dihentikan SIGTERM; tidak membuka data/pg.
- `test:auth:integration` fail-fast tanpa approval target (expected nonzero). Harness live tidak dijalankan terhadap server mana pun; tidak ada remote fixture/user/email dibuat. Guard menolak production known host dan membutuhkan exact staging-origin approval; marker bukan bukti isolasi sebenarnya.

## Gate pada checkpoint awal (historis; sebagian sudah selesai)

Owner registration, deployment serta password-only login/logout/login ulang sudah dikonfirmasi pada status terkini di atas. Tabel berikut mencatat kekurangan pada checkpoint awal, bukan daftar tindakan reset/setup yang harus diulang. Refresh expiry, recovery, SMTP, backup/restore dan aplikasi kedua tetap belum terverifikasi.

| Gate | Status | Bukti yang diperlukan |
| --- | --- | --- |
| Separate staging | Cancelled by user for the unused initial instance | Do not run staging setup/clone instructions. Staging-only branch was pushed but never started |
| Approved first real owner and credentials | Belum ditentukan/dikonfigurasi via jalur aman | Owner supplies real email, new password and operator token directly in app UI; never paste secrets in chat |
| Real SDK password/refresh/logout/reset/MFA | Belum dijalankan | Explicit first-account production canary after code release; no fixture users or blanket password resets. Do not run isolated-fixture harness against production |
| Runtime routes/cookies/revocation browser E2E | Belum end-to-end | Dua browser contexts staff/creator, invalid/crossrealm owner/grant tests, no stale-session resurrection |
| First-owner uncertain/failed creation + MFA lost-factor recovery | Belum lengkap/teruji | Recovery procedure exact identity proof/operator authority; no direct production DB manipulation |
| Postgres server migration/roles/RLS/Kong route isolation | PGlite only locally | IAM denied to browser roles, nonexposed schema, app least-privilege, direct PostgreSQL test |
| SMTP invitation/recovery | Noop dari log terakhir | Jika digunakan: SMTP TLS/delivery/redirect tests; manual admin-issued password bukan SMTP proof |
| Backup + restore app/Auth schemas and encryption/signing secrets | User waived backup prerequisite for currently unused instance; not verified | No data deletion authorized. Set backup/secure recovery before real operational use; do not report restore rehearsal as passed |
| Source/global rate limits and resource headroom | Belum evidence | Edge rules, request timeout/size, sustained CPU/RAM test, disk/log policy |
| Reviewed release scope | Dirty tree272entries at checkpoint | Exact file/commit dependency set; include preexisting migrations/features intentionally, exclude secrets/local fixture |

## Cara menjalankan live acceptance setelah target disetujui

Configure environment securely (do not commit or print): normal Supabase runtime settings plus `AUTH_INTEGRATION_APPROVED=isolated-test-target`, `AUTH_INTEGRATION_ALLOWED_ORIGIN` exact nonproduction gateway origin, `AUTH_TEST_STAFF_EMAIL`, `AUTH_TEST_CREATOR_EMAIL`, `AUTH_TEST_EMAIL_OWNERSHIP_CONFIRMED=true`, independent strong `AUTH_TEST_STAFF_PASSWORD`, `AUTH_TEST_CREATOR_PASSWORD`, `AUTH_TEST_CREATOR_RESET_PASSWORD`.

```bash
pnpm test:auth:integration
```

This creates two **approved** test identities in the isolated stack, verifies server-written provisioning proof, wrong passwords, refresh/user, TOTP AAL2 and refresh persistence, creator logout refresh rejection, known UUID password reset and signup disabled. Does not auto-delete test identities; record UUIDs then obtain approval for teardown. If uncertain provision fails, do not rerun create blindly. Harness does not prove app browser E2E, IAM Postgres grants, mail, backup or rollback by itself.

## Release sequence

1. User-selected initial release uses the existing currently unused production instance, no separate staging. Finish local checks and record outstanding real-provider evidence honestly. The staging-only package is not the app release.
2. Review dirty tree dependencies, secret scan including added files, migration SQL+snapshot/journal, tests/build. Branch before commit, stage exact files; docs separate commit. No `git add .`.
3. Obtain approval for exact GitHub release and deployment target. A push can trigger Openship auto-deploy and auto-migrate, so do not push as a harmless backup.
4. Preserve existing data and encryption/signing keys. Backup prerequisite explicitly waived by user for this unused initial instance; backup/restore remains unverified and must be arranged before operational use.
5. Deploy app with AUTH_PROVIDER legacy initially; test existing login and resource health. IAM schema exists but no real user auto-migrates.
6. After tested recovery and approved real owner account: set secure runtime Auth env, bootstrap one owner via admin session+operator token, verify username/password/TOTP. Remove bootstrap token after recovery verified. Do not migrate sole admin without recovery capability.
7. Provision approved staff/creator per person, different real emails for realms. Verify local permissions, portal ownership and access revoke before broader rollout.
8. Rollback must retain IAM marker/revocations and use a compatible failclosed build. Returning to pre-IAM binary or dropping IAM tables can resurrect local password access; not an approved rollback.

Only the three-file staging setup package was committed/pushed to `staging/auth-vps-20261018` (0305161/c83157c); it was never deployed or run on VPS. App runtime/Auth migrations were committed locally in6cdf5d7 on `release/auth-initial-20261018` after explicit combined-scope approval; push and deployment had not occurred at this documentation checkpoint. No real account reset or live login integration has been performed. First-owner UI now supports explicit bootstrap on the current admin's row using the separate operator token; fixture browser validation/header/redirect checks passed, not real remote provisioning.
