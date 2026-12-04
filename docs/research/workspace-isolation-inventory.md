# Workspace isolation implementation inventory

Scope: commercial browser web app, Windows background connector only. Status: foundation slice; customer onboarding remains unavailable. This is not a tenant-isolation readiness claim.

## Implemented foundation

- `workspaces` binds one organization/application context, without creating tenants or assigning existing data automatically.
- `workspace_members` binds workspace/company/application + existing IAM grant and principal mapping. Resolver revalidates identity issuer/subject/realm/state, active IAM organization/application/membership/grant/mapping, human staff and workspace membership every call; no role cached in tokens, no Creator/dev fallback.
- `workspace_settings` uses composite workspace+key identity. Internal reader requires fresh resolution, returns only scoped value and never falls back to global app_settings. No public route exposes this yet.
- `assertCustomerWorkspaceAccess()` always denies: release blocker for future customer entrypoints, not a replacement for existing route guards. It has not been wired to existing owner routes and does not by itself make legacy routes tenant-safe.
- Additive migrations0070/0071 create empty tables. Migration0072 adds nullable workspace_id to Content, Product, Account, content_products and content_slides; scoped composite FKs reject explicit cross-workspace links. Existing rows retain NULL, with no automatic ownership assignment. Legacy NULL links are still allowed for compatibility; this is not a substitute for scoped writers/RLS.
- Internal business readers (lib/workspaces/business.ts) require fresh workspace context and page View permission, filter every selected root/relation by workspace, and omit storage keys, passwords and payout PII. Existing public/legacy HTTP routes do not use these readers yet.
- `resolveWorkspaceSession` internal adapter derives principal from an opaque provider-verified staff session and rechecks exact session mapping/company/app against workspace context; strips provider credentials. It does not enable multi-company login or change deployment-global Auth scope. Legacy/dev tokens are rejected on this seam.
- Transactional internal writers update only Content creationMethod + ordered same-workspace products, or the named workspace caption template. Strict schemas reject caller ownership/media/PIC/Creator fields; fresh Edit/Manage page checks apply. Cross-workspace/legacy targets and unmapped Content relation rows fail closed; failed validation leaves existing details/links intact. No new registration or customer activation. A separate gated GET/PATCH workspaceContent endpoint now declares the HTTPcontract but alwaysreturns503 beforeDB inactualruntime; downstreamboundarytests mockguard only. Legacyroutesunchanged, fullauthenticatedHTTP+Supabase+restrictedDBbusinessintegration stillnotproven.
- Migration0073 adds private-media registry metadata and RLS policies for workspace_settings/workspace_media only. withWorkspaceTransaction is opt-in, denies superuser/BYPASSRLS/table-owner/inherited-owner runtime and sets transaction-local workspace after fresh authorization. RLS custom GUC is defense-in-depth against query omission, not a boundary against a credential-holder who can execute arbitrary SQL. No route/pool roles are switched automatically.
- Workspace media object-key builder + internal ready-state owner lookup exist; byte proxy, signed publication delivery, actual object writes and private bucket policy remain unimplemented. Existing public bucket/routes unchanged.
- Local PGlite policy tests are supplemented by actual PostgreSQL17.12 disposable-cluster tests:6cases verify leastprivilegedseparaterole, A/Bsinglepoolreuse,paralleltransactions,rollbackcontextreset,grantrevocation,owner/inheritedownerrejection and denial sessiontoken/legacytable reads. Reproduce pnpm test:workspace:postgres; details docs/research/workspace-postgres-verification.md. This does not provision productionroles or establish wholeapp isolation.
- Global account username/content-code constraints are unchanged. Same-name accounts across workspaces, tenant counters, PIC/Creator relations, other child tables, mutations and runtime RLS remain blockers; do not enable customer onboarding from this slice.

## Surfaces still blocking customer access

| Boundary | Representative files | Required completion |
|---|---|---|
| Login and active organization | lib/auth/runtime-config.ts, runtime.ts, session-store.ts, api-auth-middleware.ts | Replace deployment-global selection with verified workspace context; retain exact IAM enrollment and Creator realm; session selection must not confer authority. |
| Master business data | db/schema.ts, lib/api-content.ts, api-products.ts, api-accounts.ts, api-team.ts, api-creators.ts | Ownership on every root, composite cross-workspace relational constraints, typed scoped reads/writes, role/page permission checks. No blanket identity duplication. |
| Content/media operations | lib/media-registration.ts, r2.ts, app/photos/[...key], app/videos/[...key] | Workspace storage keys, authorized reads and explicit scoped publication delivery; current public immutable routes/bucket policy cannot be described as private. |
| Creator portal | lib/creator-space-*, creator-portal-auth.ts, app/api/creator-space | Exact Creator/company binding, owner-scoped jobs/discussion/payment/import; prevent cross-workspace product/PIC/reference binding. Source-only submit and Drive preview remain. |
| Publishing | lib/publication-*.ts, api-auto-schedule.ts, unggahan writes/metrics | Account/content/provider scope, attempt receipts, calendar, reconciliation and scheduling scoped per workspace; preserve unknown no blind retry. |
| Hermes Threads legacy | app/api/agent, app/api/mcp, lib/mcp-tools.ts | Legacy global key restricted to known owner scope until deliberate migration; never expose legacy tools to customer OAuth credentials. Update OpenAPI/brief on contract change. |
| Mobile MCP pilot | lib/mobile-bridge.ts, mobile-mcp-connections.ts, app/api/mobile-bridge | Migrate global JSON to typed tenant-scoped bridge/device/job tables with explicit owner backfill, host/device lease and local fencing. No actual executor yet. |
| Events, caches, aggregates | SSE/LISTEN routes, hooks/module caches, overview/metrics/search/export | Workspace event channels and payload ACL, cache key isolation, scoped joins/counters/bulk/import/export paths. |
| Settings/credentials | global app_settings, Buffer connections, crypto | Complete workspace store+credential ownership+scoped providers; no global fallback in customer routes. |
| DB execution | db/index.ts and consumers | Separate migration/admin role from least-privileged runtime; transaction-local workspace context + RLS tested under actual Postgres role, never sessionSET across pool. |

## Migration safety

Before backfill, inspect exact IAM companies/application/principal attribution and existing references. Export read-only counts/ambiguous rows, take approved DB+credential recovery backup, and obtain explicit ownership mapping. Do not use first company/defaultenv as proof for ambiguous rows. Never reset owner/Auth/Kong, delete history or overwrite credentials. Customer onboarding stays gated until all surfaces above and PostgreSQL-role tests pass.

## Validation performed / remaining

PGlite disposable tests cover fresh workspace authorization, company mismatch, grant revocation, Creator/dev rejection, composite membership FK, workspace-settings no-global-fallback, scoped business reads/page demotion, secret omission and cross-workspace product/slide constraints. A separate test creates business rows and relationships under schema through0071, applies0072, then asserts every original column/value is unchanged and only workspace_id=NULL is added. These tests are not evidence of PostgreSQL RLS, browser customer onboarding, Windows installer or real device readiness. No production/local data directory was opened by these tests.
