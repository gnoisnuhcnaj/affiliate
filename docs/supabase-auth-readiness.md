# Supabase Auth Readiness

Status diperbarui 2026-10-20: **owner fresh-start Supabase sudah login, logout dan login ulang di produksi berdasarkan konfirmasi user**. Bukan sertifikasi seluruh lifecycle/readiness: refresh expiry, reset/recovery, SMTP, backup/restore dan SSO tetap belum dibuktikan. User membatalkan staging dan mengizinkan initial rollout pada instance yang belum dipakai; fixture integration tetap dilarang memakai produksi. Bagian bertanggal lama di bawah merupakan baseline historis dan tidak mengesampingkan status terbaru ini.

## Matrix akses halaman — 2026-10-27 (implementasi lokal)

ADR-0062 beserta penyempurnaannya memisahkan Founder (IAM company owner terverifikasi), Admin dengan Manage semua halaman, dan User dengan izin Hide/View/Edit/Manage per halaman. Hanya Founder dapat mengubah matrix melalui Akses; Manage Team tidak memberi kewenangan pemberian izin atau mengganti ownership. Undangan baru menjadi User dengan default View Overview/Content/Brand Product saja. Migrasi aplikasi additive dan compatibility map tidak mengubah identity/grant/owner IAM. Sebelum deploy wajib backup/preflight dan acceptance izin API/UI; jangan menganggap perubahan ini membuktikan refresh/recovery/SSO/backup produksi. Tidak ada provisioning, password reset atau perubahan produksi untuk fixture.

## Persistent session — 2026-10-24 (lokal, belum deploy)

ADR0058 memakai absolute90hari untuk session/cookie baru Staff dan Creator, tanpa backfill sesi existing. Concurrent refresh diberi boundedwait readback owner; tetap satu provider exchange. Logout/revision/grant/expiry gates dipertahankan, tidak menerima expired JWT. Test provider palsu bukan bukti refresh rotasi/90hari produksi: Supabase inactivity/timebox, cookie retention browser dan refresh error/outage tetap dapat meminta login ulang. Tidak mengubah provider/env atau sesi user nyata; public/upstream auth acceptance tetap terpisah.

## Bantuan password Team — 2026-10-23 (lokal, belum deploy)

ADR-0057 mengganti email-only admin recovery untuk bantuan akun existing: company owner+app admin dapat menetapkan password6–256 melalui dialog Edit Staff/Creator, tanpa SMTP atau email ownership proof. Endpoint strict password mengubah exact enrolled UUID, memutus sesi aplikasi lama dan audit tanpa secret; self-reset owner, target inactive/pending/agent/no-login ditolak. Email tetap unverified, onboarding tetap invitation-only dan public recovery tetap dibatasi ownership/flag. Full suite checkpoint1398tes181file lulus, targeted tambahan reset Creator noSMTP exactUUID lulus; provider mock/browser fixture bukan bukti reset produksi. SMTP/provider minimum6/live session revocation dan lifecycle penuh masih perlu acceptance terotorisasi. Tidak ada config Auth/Kong atau password nyata yang diubah.

## Kebijakan dan bukti terbaru — 2026-10-20

User secara eksplisit memilih login **username/password tanpa autentikator** untuk semua role, termasuk admin (ADR-0050). Patch runtime mengeluarkan app session langsung setelah password dan identity binding valid; tidak membuat challenge MFA dan tidak mensyaratkan AAL2 untuk role admin. Role/grant/owner isolation, CSRF, rate limit, refresh/logout/revocation dan no-legacy-fallback tetap berlaku. Tidak menghapus faktor Auth, mereset akun, atau mengubah secret.

Reset yang disetujui telah selesai:19baris di11tabel Affiliate dengan SQL guard/COMMIT; Auth/IAM kosong sebelum reset. Setelah fresh owner didaftarkan, hotfix Origin034d1d2, issuer GoTrue dan patch password-only diterapkan, user mengonfirmasi dashboard terbuka, logout menolak halaman terlindungi dan login ulang berhasil. Dua exact media lama juga sudah dihapus dan HEAD memverifikasi tidak ada. Jangan mengulang reset/cleanup atau menganggap IAM tetap kosong setelah owner dibuat.

Patch password-only diuji lokal: admin AAL1 mendapat session tanpa mfaStart, gate admin tetap memeriksa role/grant fresh dan menolak sesudah grant dicabut. Route mengirim app cookie langsung, membersihkan cookie challenge lama, menjaga no-store/HttpOnly/Secure/SameSite dan rate limiting. Browser fixture DOM: blank2invalid/noHTTP; validonerequest/redirect tanpa field MFA; invalidpassworderror/no redirect. Semua tab QC ditutup dan fixture dihentikan. Full local run:1294tests/156files passed; ESLint errorgate/TypeScript/no-secret productionbuild passed, existing broadlocaldata trace warning retained. Bukti fixture ini terpisah dari konfirmasi user tentang login/logout/login nyata. Cleanup lokal ADR-0051 menghapus UI/backend khusus migrasi serta menempatkan create/reset pada pengelolaan akun biasa; belum di-push/deploy. Catatan MFA wajib dan workflow migrasi di bagian historis digantikan ADR-0050/0051.

## Operational observations — 2026-10-18

- User-provided Openship logs show GoTrue v2.189.0 started successfully after URL configuration, with 69 Auth migrations applied. This changed the production Auth schema; it was not a read-only startup. User-provided container output subsequently showed Auth healthy.
- A direct read-only HTTPS request to `https://supabase.livougroup.com/auth/v1/settings` using an anon key returned HTTP 200 and `disable_signup: true`. This verifies the settings response, not a signup rejection attempt or a password login/session flow.
- Logs show a noop mail client; invitations/recovery delivery is not ready. Gateway protection across REST, Storage and Studio, signing-key configuration, backups/restore and redirect allowlists remain unverified.
- User-reported disk after cleanup: 20 GB available, 71% used; total RAM remains approximately 3.6 GB. This does not establish capacity for a second staging stack.
- No remote test accounts were provisioned and no existing app users were migrated. Do not use this production Auth instance for fixtures.

## Fresh-start update — 2026-10-19 (checkpoint historis; sudah selesai)

User selected **all Affiliate application data reset and new native Supabase registration**, not legacy-account migration. Read-only user-supplied inventory:19rows/11publictables; IAMallzero; auth.users0. This scope choice is not final destructive-command approval. Do not clear shared Supabase Auth/IAM, database volumes, migration metadata or buckets globally. Media/FK exact inventory and final approval remain pending; no deletion performed.

Local patch adds `/setup` + operator-token-only `/api/setup/owner`, with serialized empty-registry reservation, inactive local staff/passwordHashNULL until provisioning succeeds, pending/uncertain no-retry and exactproof reconciliation. No session cookie is issued by setup; existing login+adminMFA reused afterward. Legacy bootstrap closes in Supabase mode. Setup code must be deployed **before** removing legacy staff. See ADR-0049.

Local verification:1286tests/155files passed, lint errorgate and no-secret production build passed (existing broad-data tracing warning remains). Browserfixture DOM interactions:6invalid blank fields/no request, one valid request/operatorheader/redirectlogin, secretscleared, uncertainretryblocked/recoveryreference. Next navigation in fixture uses shim; actual server/provider flow not yet tested. All QC tabs closed/server stopped; no screenshot visual proof for this patch.

## Confirmed requirements

- Keep self-hosted Supabase on the existing VPS; no Cloud migration approved.
- Invitation-only onboarding (ADR-0053): authorized owner/admin shares a private one-claim expiring link; no public self-registration. Recipient supplies required first/last names, email and password; Staff default Viewer, Creator portal-only.
- Login accepts Username or Email plus password. Username is generated from the full name and stable on edits. ADR-0054 now permits immediate invitation activation without OTP/SMTP. Provider technicalconfirmation is not inbox ownership; local emailVerified remainsfalse. Only recovery email stays gated and denies unverified invited addresses; the app gate does not block upstream provider recovery. Existing owner login is unchanged.
- No fabricated email, no automatic identity adoption by matching names/email.
- Preserve Staff/Creator authorization, local IDs, Creator codes, history, Payment, storage and secrets.

## Verified repository inventory

| Concern | Current implementation | Migration impact |
| --- | --- | --- |
| Staff login | app/api/auth/login/route.ts → lib/auth/login-service.ts | Never-enrolled scrypt/HMAC; enrolled server-only Supabase credentials and opaque cookie, password-only sesuai ADR-0050 |
| Staff session | lib/auth/runtime.ts, session-store.ts, session-refresh.ts, proxy.ts | Fresh DB session/grant/principal; proxy coarse routing, legacy Node/WebCrypto format still supported |
| Staff role/archive | lib/api-auth-middleware.ts#requireRoleWithToken, lib/api-team.ts | Fresh app DB remains authoritative |
| Staff create/reset | app/api/team/*, scripts/create-staff.ts | Admin provision/reset must coordinate remote Auth and local account state |
| First admin | app/api/setup/owner/route.ts; legacy bootstrap-admin only in legacy mode | Fresh-empty registry + operator token; preserve exact-proof recovery, never reopen initialized setup |
| Creator login | app/api/freelance/auth/login/route.ts, lib/freelancer-auth.ts | Separate profile/session version; owner isolation preserved |
| Creator provisioning | lib/api-freelancers.ts, Team Creator UI | Add real email and explicit Auth UUID mapping; no new staff privileges |
| Creator sessions | lib/freelancer-session.ts | Existing HMAC sessions are not Supabase JWTs |
| Realtime | lib/creator-space-events.ts, lib/creator-space-stream.ts | SSE currently uses app authorization; no forced simultaneous transport migration |
| Database | db/index.ts | PGlite local, PostgreSQL production; PGlite does not simulate GoTrue |
| Deployment | docs/deploy-openship.md | Production owner uses Supabase; native account-management cleanup remains local pending verification/release approval |

Earlier local env key-name inventory found no Supabase Auth URL/public key/provider configuration. It does not describe current VPS configuration. Later operational evidence is recorded above; no key values belong in this document.

## Blocking operational checks

Original isolated testing preference was superseded by direct GitHub → Openship initial rollout; user subsequently selected fresh registration rather than migrating a legacy owner. That reset/registration and password-only login/logout/login are complete. Do not reuse production Auth for fixtures; the fixture harness still refuses production. Configure secrets securely through env/dashboard, not chat. New cleanup deployment remains a separate push decision.

Read-only checks on the approved target:
- Exact Auth/Kong/Realtime/Postgres image versions and whether services are running.
- API gateway origin, internal server origin, public TLS/domain, accepted signing keys/JWKS.
- Public signup disabled; admin creation behavior and email confirmation policy.
- Valid public anon/publishable key vs privileged server-only admin key. Installed self-hosted release determines supported key formats.
- SMTP sender/domain/delivery and recovery redirects. Do not silently mark arbitrary email verified.
- Auth schema/config backup, encrypted secret backup and tested restore to an isolated target.
- VPS headroom and monitoring: documented capacity ~3.6GB/2core, not a promise Auth+Realtime fit.
- Reverse proxy cookies, redirects, WebSocket support if private Realtime is later selected.

## Shared staff identity and application access — ADR-0047

Target: one company staff Auth identity can access multiple explicitly granted applications, each mapped to its own stable local principal. Company membership, application grant and local role/page/capability checks are different gates. An Affiliate admin is not automatically a Konveksi admin; a company administrator does not bypass app authorization. No automatic account matching by email/name. Central store ownership, uniqueness and least-privilege application database credentials must be decided before persistent mapping/onboarding a second app.

Creator attribution can include staff (ADR-0044). It is not the same as a freelancer portal login identity: the latter remains separate from staff and cannot use staff grants.

`lib/auth/application-access.ts` is used through `identity-store.ts` and runtime session validation. Migration0056 adds private IAM tables;0057 MFA challenges;0058 DB-backed login limits;0059 persistent revocation triggers preventing session resurrection after reactivation. Login/gates route through `runtime.ts` for enrolled principals. It checks exact identity/company/app binding, active/provisioned state and local principal; role/page/owner gates remain necessary. Scope comes from server config. No SSO or onboarding of a second application has been performed. Model support alone does not prove cross-app DB credential isolation.

SSO target is a supported standards-based authorization-code/PKCE flow with per-app clients/callbacks and host-only app sessions, not parent-domain cookie sharing. Supabase OAuth Server is documented as beta; installed GoTrue v2.189.0 capability is unverified. OIDC ID tokens require asymmetric signing. Do not enable OAuth or rotate JWT secrets until isolated compatibility/lifecycle tests and explicit approval. See [ADR-0047](adr/0047-identitas-staff-perusahaan-dan-akses-aplikasi.md).

## Identity design gate

Supabase password login requires email or phone. Server resolves `(realm, username)` to a specific active local principal and Auth UUID, then uses the ordinary password API; never privileged key to bypass password validation.

Decision confirmed 2026-10-18: **Staff and freelancer portal login remain separate Auth accounts**, with distinct Auth UUIDs. If the same person needs both, the administrator must supply two different real email addresses. Staff identity may be shared across applications through explicit grants; do not duplicate staff Auth users per application. The login forms continue accepting username/password; email resolution is server-side and scoped by realm.

Do not invent alias emails, silently reuse existing Auth users, or auto-merge by email. Reject an email already bound to either realm rather than adopting it. No environment for integration testing exists yet; see `supabase-auth-development.md` before provisioning anything.

## Migration gates

1. Add opt-in adapter and local identity mapping only after identity/session design is resolved. Keep production on legacy.
2. Remote provisioning uses pending/provisioned/uncertain/failed states; a network timeout does not authorize deleting/adopting a remote account.
3. Existing scrypt hashes are not assumed importable. Admin-approved password resets require communication and a recovery procedure; no bulk reset yet.
4. Verify official server session/cookie integration and token validation. Auth outage must fail closed for migrated accounts; no legacy downgrade fallback.
5. Fresh app DB checks enforce role, archive, page grants and ownership regardless of JWT metadata.
6. Test login, expiry/refresh, reset, revocation, logout, two realm contexts and browser cookie behavior before enabling any live user.
7. Deploy/cutover requires exact scope/target approval and first-admin recovery; rollback must not resurrect revoked credentials. User waived backup prerequisite for currently unused initial production instance; backup/restore remains unverified and no data deletion is authorized.

## Realtime gate

Private Supabase Broadcast is a separate decision. It needs accepted JWTs, topic RLS and explicit membership. Authorization is cached until JWT refresh/expiry, not checked on every broadcast. Sensitive content should remain behind fresh app APIs. Retain existing SSE until isolation, revocation bounds, reconnect and deployment tests pass; do not run both primary transports accidentally.

## Current verification

- Internal transport patch (2026-10-19): optional exact-host-allowlisted Kong origin via `SUPABASE_AUTH_INTERNAL_URL`+`SUPABASE_AUTH_INTERNAL_HOST`, canonical HTTPS `SUPABASE_AUTH_URL`/issuer unchanged. SDK mocked tests cover internal password/refresh/user/logout/admin/MFA routing and reject internal token issuer/redirect without public fallback. No schema/session/signing-key change. Actual network/alias/issuer/login on VPS remains unverified; follow Internal linkage table in deployment guide.
- SDK `@supabase/supabase-js`2.118.0 installed, server-only per-operation clients with public/password vs admin key separation. Transport failure/redirect/5xx/429 do not retry rotating credentials; issuer/subject/audience/expiry/AAL bindings checked on server-returned tokens.
- Persistent store/session tests use in-memory PGlite, never app data/pg or production. Coverage includes uniqueness, enrollment no-downgrade, encrypted/hash-bound cookies, revocation, concurrent/abandoned refresh leases, late refresh after logout, owner-only provisioning, uncertain outcomes, first-owner bootstrap, reset revision, MFA replay/scope and operation-proof reconciliation. Provider endpoints are mocked.
- Runtime login keeps username/password. `AUTH_PROVIDER=legacy` defaults; any enrollment marker blocks old password/cookie even when provider flag rolls back. Admin login follows the user-selected password-only policy (ADR-0050), without a new MFA challenge. Standalone migration UI is retired (ADR-0051). Normal account creation reserves IAM atomically; password reset is a separate owner-authorized action from profile edits, with no bulk action. GETs now perform fresh server identity checks; page/layout and SSE preserve role/owner gates.
- Final local regression:1260 tests/152files passed, followed by production build passed; TypeScript noEmit and whole-project ESLint error gate passed. Build warns about broad local data tracing; existing lint warnings remain. Targeted Auth/client-boundary:98tests/21files passed. Browser fixture DOM/interactions passed for login/MFA/migration/reset display; screenshot capture timed out. This does not establish real provider/browser integration. Detailed evidence/blockers: [release checklist](auth-release-checklist-2026-10-18.md).
- Historical settings-only evidence was not a live lifecycle test. Subsequent user-operated fresh registration and password-only login/logout/login are recorded above; no production account migration was used. The ADR-0051 cleanup itself is local-only, with no new provider calls, deployment or production writes.
- Remaining verification: actual refresh after expiry, password reset/recovery including sole owner, request/edge rate limits, IAM/API least-privilege PostgreSQL and second-app/SSO isolation. SMTP required only for email flows and remains noop; backup/restore not tested, prerequisite waived for the unused initial release. Staging cancelled, no production fixture users authorized. First real owner and password-only login/logout/login are confirmed as recorded at the top; do not relabel those completed steps as pending.

## Official references

- https://supabase.com/docs/reference/javascript/auth-signinwithpassword
- https://supabase.com/docs/guides/self-hosting/auth/config
- https://supabase.com/docs/guides/realtime/authorization
