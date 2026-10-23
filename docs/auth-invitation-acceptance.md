# Invitation acceptance

Status2026-10-21: local direct-activation implementation tested; no live acceptance or production activation performed. ADR-0054 supersedes signup-email verification in ADR-0053. **Current invitations activate immediately without OTP/SMTP**, retain local email ownershipfalse, and grant only after exact provisioning/claim proof. AUTH_SELF_SERVICE_ENABLED gates recovery only. App recovery rejects unverified invited addresses, but this does not disable Supabase recovery upstream; review provider/gateway policy before enabling mail. The confirmation sequence below is historical/optional verified-email acceptance, not the active invitation flow. This checklist does not authorize infrastructure changes, sending email, creating real accounts or enabling self-service.

## Current access assistance (ADR-0057, 2026-10-23)

SMTP remains deferred. Company owner+app admin can set a new password from Edit Staff/Creator using a separate Save password action, including for invited email-unverified accounts. Verify exact UUID/scope, target active, owner self-reset denied, minimum6/max256, immediate session invalidation, audit without secret, and uncertain response blocked. This does not verify email or enable public recovery. The email-only admin recovery rule later in this historical checklist is superseded for Team assistance; public email recovery policy remains unchanged. Tests use synthetic provider only; no real reset is authorized here.

## Target and readiness

Use an explicitly approved isolated GoTrue v2.189-compatible stack with its own database, signing keys, app instance and approved test email addresses. Do not point a laptop fixture or test harness at production Supabase. Existing owner production login is not evidence for invitation/recovery.

- Verify canonical issuer and private transport independently; retain Origin/redirect/timeouts/no-retry restrictions.
- Public signup must remain disabled before, during and after acceptance.
- Configure provider SMTP and sender safely. Use provider confirmation/recovery templates that display the current OTP code (`{{ .Token }}` in the provider template syntax); do not log codes, email bodies or links. Confirm installed-release template variables and configured OTP length/expiry. A successful resend API response is not proof of delivery.
- `AUTH_SELF_SERVICE_ENABLED` defaults false. Do not set it on production as part of a local test. Gate acknowledgement cannot detect a noop SMTP client.
- Review private IAM permissions on every new table, migration SQL/FKs and deployment auto-migration behavior. Arrange scoped app+Auth backups/key recovery before operational use; historical initial-instance backup waiver is not a restore rehearsal.

## Invitation and confirmation

1. Owner + app admin generates one Staff link and one Creator link. The raw secret appears only in the creation response/link fragment; a later list must not recover it. Non-owner admin cannot create/revoke authority-bearing invitations.
2. GET/prefetch/preview of the link does not claim an invitation. Explicit activation requires first and last name, real email and a strong password. Missing required fields sends no request.
3. Two simultaneous claims cannot create two principals/provider users. Username collisions produce different valid handles, preserving original names. Client-submitted role/company/application/realm overrides must be rejected.
4. Before email proof, Staff is inactive/nonselectable with no staff membership/app grant; Creator cannot enter the portal or become a new Content attribution target. Legacy username/password/cookie fallback remains blocked.
5. Verify unconfirmed admin create stores operation metadata, sends no email itself, and signup resend delivers a code while public signup remains disabled. Existing email conflict must not adopt, reset or delete the pre-existing remote user.
6. Wrong/expired/replayed codes and mismatched subject/email/operation metadata fail. Provider session tokens must not appear in browser responses/storage. Successful proof yields Staff Viewer + existing read-access defaults, or Creator portal-only; then require normal login.
7. Expire/revoke an invite during remote creation/verification and change the target profile or inviter authority. Late responses must not activate it. A claimed invitation cannot be reissued or blindly created again after ambiguous timeout. Recovery of an uncertain operation needs explicit UUID/operation proof, not an email search.
8. Verify resume rules on reload, capability-cookie expiry, resend cooldown and verification attempt limits. An abandoned pending account must remain closed without deleting its reservation or shared Auth user automatically.

## Login, profile and recovery

- Username and verified email identify the same account in the intended realm/company/application and share the same login-attempt bucket. Incorrect and unknown identifiers produce generic failures. Email/username from the other realm cannot cross over.
- Existing owner still logs in without re-registration. Local legacy admin still logs in through local PGlite without contacting production Auth.
- Structured first/last names are editable only through permitted profile operations; Username stays stable. Legacy names are not auto-split; existing timestamps/IDs and Content/Payment history remain unchanged. Date joined is generated server-side in Asia/Jakarta and never submitted from New/Edit dialogs.
- Admin recovery action sends only through the provider; it does not accept or set the user's new password. Self-service recovery response must not disclose account existence.
- Recovery code proof binds exact UUID/email/issuer/realm and a short-lived server capability. A password change consumes that capability once, revokes app sessions/revision before the remote mutation and never creates grants or elevates roles.
- Verify wrong subject, expired proof, concurrent completion, remote timeout, revoked/archived target and lost response. Old password/session cannot regain access after a later profile reactivation.
- Test sole-owner email recovery using only the approved isolated identity. A local mock cannot establish operational owner recovery or mail delivery.

## Evidence

Record versions, target approval reference, date and pass/fail outcomes only. Never record real passwords, OTP codes, invitation secrets, service keys, access/refresh tokens or SMTP credentials in committed evidence. Keep provider UUIDs/recovery references only where appropriate for the approved test; fixture teardown requires its own scoped approval and must not auto-delete shared users.

Local fullsuite, strict TypeScript, lint/build and Affiliate-QC results belong in ADR-0053 once completed. Any item above not exercised remains unverified even when mocks pass.
