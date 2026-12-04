# Remote Mobile MCP Control

## Primary goal
User menghubungkan MCP client pilihan mereka ke website untuk mengontrol HP yang mereka izinkan, lalu dapat mencabut akses agent tanpa menghapus pairing Windows–HP. First acceptance uses the existing internal workspace; customer/multi-company activation is not inferred from this slice.

## Phase 0 — Documentation discovery
**How this serves the primary goal:** reuse actual native APIs and security invariants rather than replacing the inventory connection.

Read: Next route-handler reference `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md`; native lifecycle/user/machine modules; `tests/workspace-postgres.integration.ts:571-646`; `tests/native-mobile-session.test.ts`.
Allowed APIs: handleNativeLifecycle; createNativeClientSessionStore; handleNativeUserRequest; handleAuthorizedNativeConnector; NativeMobileMcp; createNativeConnectorClient; runNativeConnectorOnce. Copy the integration-test composition, not permissive policy fixtures. Existing production inventory acceptance is complete; older release HOLD documents are historical.
Verification: confirm exact signatures and credential boundaries. Guard: never reuse inventory-only SQL permissions as native authority or stub production capabilities with a no-op.

## Phase 1 — Authorized native gateway
**How this serves the primary goal:** give authenticated MCP clients a durable, device-bound session with revoke checks on every operation.

Implement a server composition using native lifecycle + user HTTP and exact delegated connector selection. Use dedicated restricted native web/machine/authority pools, fail closed when disabled/unconfigured, and persisted consent/resource policy. Preserve the read-only inventory endpoint. Wire explicit control OAuth consent and resource metadata consistently; no automatic elevation of read grants.
References: native-client-sessions.ts; native-user-runtime.ts; native-machine-authority.ts; integration-test composition above.
Verification: initialization, tools discovery, queued command, session DELETE/revoke, invalid/stale/wrong-user/session/bridge bindings; disabled/configuration guards. Guard: no owner DB fallback, arbitrary connector selection, token logging, or permissive host/file/cloud policy.

## Phase 2 — Windows native execution
**How this serves the primary goal:** execute authorized upstream tools on the existing paired Windows host without exposing ADB inbound.

Reuse NativeMobileMcp and runNativeConnectorOnce with durable receipts, host lock, resource checks, cancellation and exact bridge session binding. Add explicit local control consent separate from stored status-only auto-resume. Preserve credential directory, existing pairing, managed ADB verification and status startup behavior.
References: connector/core/native-connector-runner.ts; native-connector-client.ts; native-resource-policy.ts; apps/device-connector/main.mjs; tests/native-mobile-session.test.ts.
Verification: mocked host round-trip, no duplicate execution, abort/unknown outcomes, unapproved resources rejected, original inventory startup regression tests. Guard: never silently convert status consent to control consent or auto-retry uncertain mutating calls.

## Phase 3 — Verify and document
**How this serves the primary goal:** distinguish working integration from unsupported resources and untested hardware.

Run focused Vitest suites, TypeScript and relevant lint; inspect route/client contract pairs and documented capabilities. Update affected protocol/deployment docs and ADR using next free number. All upstream catalog tools remain schema-preserving; unsupported host/file/cloud/recording resources remain fail-closed and explicitly documented, not claimed ready.
Verification: tests must run without opening local data/pg; inspect active dev processes first. Real Windows/HP acceptance, production grants/deploy and any browser QC require the appropriate environment/authorization. No UI edits planned; if needed, follow ReUI and mandatory browser QC.

## Continuation — native onboarding and build (2026-12-04)
**How this serves the primary goal:** let a human actually complete the client authorization and review operations through the website, rather than calling internal JSON adapters manually.

Reuse AgentConsentFlow, AgentGrantFlow and NativeOperationReview at `/agent-access/native`, with fresh Manage permission and exact configured workspace. Keep old single-TikTok consent text only on its old path; native mode explains screen/interactions and per-command approval. Manual client registration validates callbacks and sends no model secret. Operator review refreshes while the tab is visible and pauses during a decision.

Scope-specific native audience/discovery/login-return/pending cookie must remain separate from inventory; follow ADR-0073. Native issuer uses path-based OAuth discovery, supports PKCE and exact callbacks, and does not advertise DCR. Deliberate internal native bundle/build profile must preserve app identity/pairing and never auto-consent control. Existing customer/status builds unchanged.

Verification: focused UI/server page tests, SDK OAuth interoperability with synthetic browser/transport + disposable PostgreSQL, callback/token wrong audience denial, inventory regressions, bundle tests; browser fixture QC in Affiliate-QC then close tabs. Real client/device/installer and production remain release gates.

## Boundaries
No production mutation, deployment, installer publication, commit/push, worktree, pairing reset, or real phone action in this implementation authorization. Preserve unrelated dirty files. Customer multi-company rollout and full per-tool hardware acceptance remain separate release gates, not silently enabled.
