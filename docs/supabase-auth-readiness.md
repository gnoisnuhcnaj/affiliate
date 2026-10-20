# Supabase Auth Readiness

Status: local implementation under release verification, 2026-10-18. **Production cutover is not enabled or verified.** Runtime login/session/gates now support opt-in mapped Supabase identities, defaulting to legacy for never-enrolled users. Real provider lifecycle, operator recovery, deployment and browser acceptance remain verification gates; see ADR-0048. User selected initial rollout on the existing unused production instance, cancelled separate staging and waived backup as an initial prerequisite. Preserve existing data; do not run fixture integration against production or claim restore was tested. Do not describe this as production-ready.

## Kebijakan dan bukti terbaru — 2026-10-20

User secara eksplisit memilih login **username/password tanpa autentikator** untuk semua role, termasuk admin (ADR-0050). Patch runtime mengeluarkan app session langsung setelah password dan identity binding valid; tidak membuat challenge MFA dan tidak mensyaratkan AAL2 untuk role admin. Role/grant/owner isolation, CSRF, rate limit, refresh/logout/revocation dan no-legacy-fallback tetap berlaku. Tidak menghapus faktor Auth, mereset akun, atau mengubah secret.

Reset yang disetujui telah dijalankan user:19baris di11tabel Affiliate terhapus dan transaksi COMMIT dengan guard, Auth/IAM tetap kosong saat reset. Aplikasi kemudian running, form `/setup` muncul dan user melaporkan pendaftaran owner berhasil. Login sempat gagal Origin, diperbaiki034d1d2; konfigurasi issuer GoTrue kemudian dilengkapi operator dan user mengonfirmasi form autentikator muncul. **Belum ada bukti dashboard Supabase berhasil terbuka**; pilihan sukses sebelumnya telah dikoreksi user. Dua media lama masih belum dihapus.

Patch password-only diuji lokal: admin AAL1 mendapat session tanpa mfaStart, gate admin tetap memeriksa role/grant fresh dan menolak sesudah grant dicabut. Route mengirim app cookie langsung, membersihkan cookie challenge lama, menjaga no-store/HttpOnly/Secure/SameSite dan rate limiting. Browser fixture DOM: blank2invalid/noHTTP; validonerequest/redirect tanpa field MFA; invalidpassworderror/no redirect. Semua tab QC ditutup dan fixture dihentikan. Full local run:1294tests/156files passed; ESLint errorgate/TypeScript/no-secret productionbuild passed, existing broadlocaldata trace warning retained. Ini bukan bukti login produksi; tunggu deploy dan login/logout/login nyata. Catatan MFA wajib di bawah adalah histori yang digantikan ADR-0050.

## Operational observations — 2026-10-18

- User-provided Openship logs show GoTrue v2.189.0 started successfully after URL configuration, with 69 Auth migrations applied. This changed the production Auth schema; it was not a read-only startup. User-provided container output subsequently showed Auth healthy.
- A direct read-only HTTPS request to `https://supabase.livougroup.com/auth/v1/settings` using an anon key returned HTTP 200 and `disable_signup: true`. This verifies the settings response, not a signup rejection attempt or a password login/session flow.
- Logs show a noop mail client; invitations/recovery delivery is not ready. Gateway protection across REST, Storage and Studio, signing-key configuration, backups/restore and redirect allowlists remain unverified.
- User-reported disk after cleanup: 20 GB available, 71% used; total RAM remains approximately 3.6 GB. This does not establish capacity for a second staging stack.
- No remote test accounts were provisioned and no existing app users were migrated. Do not use this production Auth instance for fixtures.

## Fresh-start update — 2026-10-19

User selected **all Affiliate application data reset and new native Supabase registration**, not legacy-account migration. Read-only user-supplied inventory:19rows/11publictables; IAMallzero; auth.users0. This scope choice is not final destructive-command approval. Do not clear shared Supabase Auth/IAM, database volumes, migration metadata or buckets globally. Media/FK exact inventory and final approval remain pending; no deletion performed.

Local patch adds `/setup` + operator-token-only `/api/setup/owner`, with serialized empty-registry reservation, inactive local staff/passwordHashNULL until provisioning succeeds, pending/uncertain no-retry and exactproof reconciliation. No session cookie is issued by setup; existing login+adminMFA reused afterward. Legacy bootstrap closes in Supabase mode. Setup code must be deployed **before** removing legacy staff. See ADR-0049.

Local verification:1286tests/155files passed, lint errorgate and no-secret production build passed (existing broad-data tracing warning remains). Browserfixture DOM interactions:6invalid blank fields/no request, one valid request/operatorheader/redirectlogin, secretscleared, uncertainretryblocked/recoveryreference. Next navigation in fixture uses shim; actual server/provider flow not yet tested. All QC tabs closed/server stopped; no screenshot visual proof for this patch.

## Confirmed requirements

- Keep self-hosted Supabase on the existing VPS; no Cloud migration approved.
- Accounts created by admin, no public self-registration.
- Users keep username/password login. Admin supplies a real email for the internal Supabase identity.
- No fabricated email, no automatic identity adoption by matching names/email.
- Preserve Staff/Creator authorization, local IDs, Creator codes, history, Payment, storage and secrets.

## Verified repository inventory

| Concern | Current implementation | Migration impact |
| --- | --- | --- |
| Staff login | app/api/auth/login/route.ts → lib/auth/login-service.ts | Never-enrolled scrypt/HMAC; enrolled server-only Supabase credentials and opaque cookie, password-only sesuai ADR-0050 |
| Staff session | lib/auth/runtime.ts, session-store.ts, session-refresh.ts, proxy.ts | Fresh DB session/grant/principal; proxy coarse routing, legacy Node/WebCrypto format still supported |
| Staff role/archive | lib/api-auth-middleware.ts#requireRoleWithToken, lib/api-team.ts | Fresh app DB remains authoritative |
| Staff create/reset | app/api/team/*, scripts/create-staff.ts | Admin provision/reset must coordinate remote Auth and local account state |
| First admin | app/api/setup/bootstrap-admin/route.ts | Maintain recovery path, never lock out the only admin |
| Creator login | app/api/freelance/auth/login/route.ts, lib/freelancer-auth.ts | Separate profile/session version; owner isolation preserved |
| Creator provisioning | lib/api-freelancers.ts, Team Creator UI | Add real email and explicit Auth UUID mapping; no new staff privileges |
| Creator sessions | lib/freelancer-session.ts | Existing HMAC sessions are not Supabase JWTs |
| Realtime | lib/creator-space-events.ts, lib/creator-space-stream.ts | SSE currently uses app authorization; no forced simultaneous transport migration |
| Database | db/index.ts | PGlite local, PostgreSQL production; PGlite does not simulate GoTrue |
| Deployment | docs/deploy-openship.md | Production app remains legacy; local SDK/runtime integration and IAM migrations must pass release gates before deployment/cutover |

Earlier local env key-name inventory found no Supabase Auth URL/public key/provider configuration. It does not describe current VPS configuration. Later operational evidence is recorded above; no key values belong in this document.

## Blocking operational checks

Original isolated testing preference has been superseded for this initial unused instance: user requested direct GitHub → Openship release with existing legacy login preserved, followed by explicit first-real-owner enrollment. Do not reuse production Auth for fixtures; the opt-in fixture harness still refuses production. Configure secrets securely through env/dashboard, not chat.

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
- Runtime login keeps username/password. `AUTH_PROVIDER=legacy` defaults; any enrollment marker blocks old password/cookie even when provider flag rolls back. Admin login follows the user-selected password-only policy (ADR-0050), without a new MFA challenge. Admin per-person migration UI is separate from ordinary edit, no bulk action. GETs now perform fresh server identity checks; page/layout and SSE preserve role/owner gates.
- Final local regression:1260 tests/152files passed, followed by production build passed; TypeScript noEmit and whole-project ESLint error gate passed. Build warns about broad local data tracing; existing lint warnings remain. Targeted Auth/client-boundary:98tests/21files passed. Browser fixture DOM/interactions passed for login/MFA/migration/reset display; screenshot capture timed out. This does not establish real provider/browser integration. Detailed evidence/blockers: [release checklist](auth-release-checklist-2026-10-18.md).
- Read-only production settings evidence above is not a live lifecycle test. No real provider password/provision/reset/MFA calls or account migrations have been executed by this implementation task. No deploy/push/cutover performed.
- Remaining activation checks: configured real first owner and runtime secrets through secure UI/env, actual GoTrue login/MFA/session behavior, first-owner/MFA lost-factor recovery, request/edge rate limits and IAM/API DB privileges. SMTP required only for email flows and remains noop; backup/restore not tested, prerequisite waived for this unused initial release. Staging cancelled, no fixture users authorized. Actual production login readiness **not verified**.

## Official references

- https://supabase.com/docs/reference/javascript/auth-signinwithpassword
- https://supabase.com/docs/guides/self-hosting/auth/config
- https://supabase.com/docs/guides/realtime/authorization
