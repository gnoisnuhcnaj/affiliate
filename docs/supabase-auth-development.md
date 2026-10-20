# Supabase Auth Development

Status: isolated test-environment specification and local opt-in runtime implementation, 2026-10-18. No staging infrastructure or test accounts provisioned; production authentication has not switched. Separately, the user configured the existing production gateway/Auth and supplied logs showing Auth startup migrations; see `supabase-auth-readiness.md` for provenance and limits. Production remains out of bounds for test fixtures.

## Current login policy — 2026-10-20

User selected username/password-only login for every staff role, including admin (ADR-0050). The app no longer starts an MFA challenge at login or requires AAL2 for admin authorization. Existing account identities and provider factors are preserved; no password/key reset is required. Role, page, company/app grant, owner checks, CSRF, rate limiting and opaque-session revocation remain mandatory. Existing MFA helpers/tests cover compatibility, not an optional MFA feature currently offered to users. Earlier MFA-required acceptance notes below are superseded by this policy.

## Confirmed identity model

- Admin creates accounts; no public signup.
- Login uses username/password.
- Admin supplies a real email for Supabase Auth internally.
- Staff and freelancer portal login use separate Auth UUIDs and separate real email addresses, even if operated by the same person. Creator attribution may include staff; attribution is not a portal login.
- One company staff identity may map explicitly to several applications; organization membership, application grant and local principal/role are separate. Do not duplicate staff Auth UUIDs per app or grant access by email/name.
- App DB roles, ownership, archive state and page grants remain authoritative. Private IAM store/session integration is implemented locally and under verification; SSO and a second-app onboarding are not implemented. See [ADR-0047](adr/0047-identitas-staff-perusahaan-dan-akses-aplikasi.md).

## Current initial-release decision: production first, no separate staging

Updated decision confirmed 2026-10-18: user cancelled staging and clarified that the production instance is not used by anyone. Backup was explicitly waived as a prerequisite for this initial rollout. Preserve all existing data; no database reset/deletion, credential rotation or bulk account migration is implied. Release through GitHub → Openship with legacy login first, then explicitly enroll the approved real owner through the UI and verify actual login/MFA/session behavior. Do not run fixture tests against production. Backup/restore has not been verified; establish it before operational use.

The earlier same-VPS staging plan and three-file staging-only branch remain historical/unused. Do not run their setup/clone instructions for this rollout. Host resource inspection showed approximately1GiB available RAM,20GiB available disk and no swap-out during the short vmstat sample; this is not a sustained load test. The specifications below remain requirements only if isolated testing is selected again, not prerequisites to create a cancelled staging stack.

Candidate: validate the official GoTrue v2.189.0 Auth+Postgres development composition rather than guessing which services to remove from the full Supabase template. Standalone GoTrue tests do not establish Kong/SMTP/public route parity; those require a separate gateway/deployment acceptance. Use distinct container/project names, network, volumes, credentials and bounded resources; never connect staging to production Postgres or production Auth. No remote staging resources have been created.

Read-only laptop inventory: 8 GiB physical RAM, approximately 21 GiB disk available; docker, supabase, colima and orb commands not found on PATH. No listeners found on default ports 54321–54323 at inspection time. This does not prove those products are absent from the machine. No container runtime was installed. Subsequent work installed the official Supabase JavaScript SDK in the project and ran local tests/build and a disposable browser UI fixture, without starting local Supabase or touching production data.

Planning baseline for an isolated full-stack staging deployment: 4 vCPU, 8 GiB RAM and at least 80 GiB SSD, with additional budget for images, logs and backups. These are sizing estimates, not guaranteed requirements or a purchase instruction; verify the official requirements for the exact self-hosted release and actual measured service usage before provisioning. A smaller Auth-focused subset needs separate supported-composition validation, not deleting services from a template by guesswork.

Staging must have its own Postgres database/volume, Auth signing keys, project keys, TLS domain, SMTP test configuration, and application instance. Match Auth/API capabilities against the production self-hosted release before cutover. Never point staging at production DATABASE_URL, Auth, bucket credentials or real accounts. Do not use a second project pointing at the same production database as 'isolation'.

Network baseline: expose only application/gateway HTTPS through a reverse proxy; keep Postgres, internal Auth and administration endpoints private. Use restricted SSH access, firewall, current supported OS/container releases, log rotation and resource monitoring. Require backups including the Auth schema and secure secret recovery, then rehearse restore on a separate disposable target.

Before any remote setup, obtain the chosen staging provider/host, ownership/authorization, exact deployment method, domain/TLS plan and approved access mechanism. Check the target read-only first. Installation/downloads, infrastructure startup, mail sends and secret changes require explicit approval. Do not request private keys/passwords in chat.

## Configuration requirements

| Setting | Development requirement |
| --- | --- |
| Database | Dedicated test Postgres; never production DATABASE_URL or the app's live PGlite directory |
| Auth API | Isolated gateway origin; verify installed release endpoints and key types |
| Signing secrets | Fresh development-only signing keys, never reused from production |
| Public API key | anon/publishable key supported by that release |
| Privileged key | Server-only development admin key; never browser imports or logs |
| Registration | Disabled for public users; test that the public signup endpoint rejects creation |
| Email | Admin-supplied, authorized real test addresses; no fabricated aliases as identities |
| Mail | Local mail-capture for flow inspection; verify actual SMTP/TLS/domain separately before production |
| Redirects | Exact local callback URLs/ports only; avoid wildcard external redirects |
| Storage | No production storage credentials; Auth tests do not require media uploads |
| Application provider | Existing legacy login unchanged until a tested opt-in runtime adapter is implemented |

`lib/auth/runtime-config.ts` now selects opt-in runtime provider configuration, default legacy. `AUTH_PROVIDER=supabase` plus required settings makes explicit per-account provisioning available; it does not automatically migrate users. Existing enrolled markers block legacy fallback even if configuration is disabled. Do not enable on production before release gates.

Runtime uses official server-only SDK `supabase-client.ts`, `identity-store.ts`, opaque `session-store.ts`/`session-refresh.ts`, MFA challenge and explicit provisioning/reset/reconciliation. The original `provider.ts`/`supabase-server.ts` transport remains a mock-tested preparation seam, not the live token-retaining session implementation. Tests inject fake provider HTTP or dependencies and in-memory PGlite; no real credentials or network calls. See ADR-0048 for authority, no-downgrade, refresh uncertainty and owner recovery boundaries.

Internal transport tests use only injected mocked fetch and synthetic Docker aliases. `SUPABASE_AUTH_URL` remains canonical HTTPS issuer identity; pair optional `SUPABASE_AUTH_INTERNAL_URL` with exact `SUPABASE_AUTH_INTERNAL_HOST` on port8000 for server SDK transport. Never point the fixture harness at production merely to verify internal routing. Keep the old preparation-only direct fetch helper public-only; it is not the runtime SDK path. No secret/network change is implied by enabling mocked internal configuration.

Run the focused mock/regression checks without opening app PGlite:

```bash
pnpm exec vitest run tests/auth-application-access.test.ts tests/supabase-auth-adapter.test.ts tests/auth-provider-config.test.ts tests/staff-auth.test.ts tests/session-token.test.ts
```

Full suite/build requires the development server to be stopped gracefully. Login MFA and per-account migration UI changed; Affiliate-QC browser verification is required before declaring UI complete. Live provider/session acceptance remains pending. Fullsuite checkpoints and build pass do not remove isolated integration/restore requirements.

## Separate app test data

A Supabase Auth test account is not sufficient by itself: integration also needs an isolated app database containing explicit local principal→Auth UUID mappings. Use a dedicated app test instance/DB or an integration test harness, not a production user. If using PGlite for app data, exactly one process owns its directory; independent tests use in-memory PGlite instead.

Use two approved test identities (Staff and Creator) with different real emails and usernames. Never extract passwords from the existing app or copy existing scrypt hashes into auth.users. Test passwords are not committed, printed, or embedded in scripts.

## Acceptance sequence

1. Confirm test environment resource/port isolation, exact service versions, health, email capture and signup disabled.
2. Confirm admin-only provisioning. Simulate remote timeout and ensure no blind account adoption/deletion or duplicate local mappings.
3. Verify username resolves to the intended realm-specific Auth UUID, and wrong credentials return generic errors without email disclosure.
4. Verify session expiry, refresh, logout, admin reset, archive and role/page revocation. Confirm no fallback to legacy credentials for migrated accounts.
5. Open Staff and Creator in separate browser profiles; confirm no identity/role crossover, and no other Creator data.
6. Test recovery of the first admin on the isolated stack before attempting a real rollout. Verify the selected password-only admin/owner policy and secret-free audit of provisioning, grant/revoke and reset before live onboarding.
7. Verify two applications with one staff identity but independent local IDs/roles: missing grant denied, company/app revocation effective, creator attribution does not change login realm, and other-company identities denied. Verify central-store authority and least-privilege DB credentials before sharing business data infrastructure. SSO additionally requires installed-version compatibility, per-client exact callbacks, PKCE/state/nonce, issuer/audience rejection, app vs global logout and isolated host-only cookies. Do not rotate shared signing keys as part of a preparation test.
8. Only then evaluate private Realtime Broadcast with topic authorization and documented JWT revocation bounds. Keep SSE until transport parity is proven.
9. Capture evidence and a rollback rehearsal. A local pass does not establish production proxy/mail/resource readiness.

## Deployment boundary

Provisioning infrastructure, changing production Supabase services/secrets, sending real invitations, resetting existing passwords and enabling the new auth provider each require approval for a concrete target. This document authorizes none of those operations by itself.
