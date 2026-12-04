# Local PostgreSQL workspace verification

Date: 2026-11-13. Status: tested against PostgreSQL17.12 Homebrew on macOS; not production/deploy verification.

## Reproduce

`corepack pnpm test:workspace:postgres`

Binary path defaults to `/opt/homebrew/opt/postgresql@17/bin`; set WORKSPACE_TEST_PG_BIN to another trusted local PostgreSQL bin directory if needed. Requires initdb/pg_ctl binaries. No Docker or running PostgreSQL service required.

Launcher creates an owner-only temporary directory and disposable cluster, disables TCP listeners, uses private Unix socket permissions0700 and rejects host authentication. Owner/runtime credentials are confined to cluster-local roles, not application .env. Environment DATABASE_URL/REALTIME_DATABASE_URL/PG* external targeting is cleared. Test accepts only a launcher-generated marker in tempdirectory and no arbitrary connectionURL.

All project migrations are applied to this disposable cluster. Runtime is a distinct LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE role with exact SELECT grants for auth-context lookup and DML only workspace_settings/workspace_media. No runtime grant for iam.sessions or legacy accounts. Owner role remains separate for migration/fixture setup. Test cluster stops via pg_ctl fast (transactionrollback/gracefulprocessshutdown, notkill9) and temporary directory is removed only after successful stop. If stopfails, directory is retained and printed. SIGKILL/hostcrashcleanup is not guaranteed; do not run launcher as unattended productionservice.

## Six verified cases

1. Restricted role + no workspace context yields zero rows; unscoped insert denied.
2. Same single-connection pgPool reused A→B→A never exposes priorworkspace. Local setting empty/null outside transactions.
3. Crossworkspace INSERT rejected; failed applicationoperation rolls back writes and context.
4. Two simultaneous transactions on max2poolconnections keep distinct settings/media visibility.
5. Exactworkspace membership and freshgrant required; revoked grant denied; owner/superuser/inheritedowner runtime rejected.
6. Runtime cannot SELECT provider sessiontokens or legacy accounts due absent grants.

Actual code exercised: lib/workspaces/transaction.ts#withWorkspaceTransaction and context.ts#resolveWorkspaceContext, Drizzle node-postgres driver, pgPool, migrations0070–0073. This is not just SETLOCALROLE in PGlite.

## Installation side effects and safety

Installed Homebrew postgresql@17 locally; brew may also initialize its default empty localcluster as package behavior. No brew services start was executed; brewservices reports none. Tests use separate tempclusters only, never Homebrew defaultcluster, data/pg or liveDATABASE_URL. PostgreSQL binaries remain installed for futuretests. No cloud/VPS/productionS3 writes, deploy, commit or push.

## Limits

Proof covers only workspace_settings/workspace_media policies and currentinternalresolver/transaction seam. Otherbusiness tables/legacyroutes/SS E/caches/publicmedia/agentMCP/bridge and multi-company login still require isolation. Current leastprivilegedtestrole cannot run the entire app, nor should its grants be broadened blindly. Databasecredentialholder can set customGUC; RLS is defense-in-depth against queryomission, not isolation from arbitrarySQL/credentialcompromise. Production grants, trustedservercontext, role separation and end-to-end tests remainreleasegates. No wholeapplicationcommercial-readinessclaim.
