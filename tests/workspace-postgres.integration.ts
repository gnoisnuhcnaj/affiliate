import { getInternalInventoryBinding, validateInternalInventoryBinding } from '@/lib/agent-auth/internal-inventory-policy'
import { beginAgentConsent, decideAgentConsent, registerAgentClient } from '@/lib/agent-auth/consent'
import { AGENT_ACCESS_TTL_MS, AGENT_CONTROL_SCOPE, AGENT_CONTROL_TTL_MS } from '@/lib/agent-auth/contract'
import { AGENT_NATIVE_PENDING_COOKIE, AGENT_PENDING_COOKIE, handleAgentAuthorizationStart, stageAgentAuthorization, resumeAgentAuthorization } from '@/lib/agent-auth/pending'
import { handleAgentBrowserRequest, handleAgentWorkspaceChoices } from '@/lib/agent-auth/browser'
import { handleInternalInventoryConnections } from '@/lib/agent-auth/internal-inventory-browser'
import { exchangeAgentCredential, readAgentCredentialDevices } from '@/lib/agent-auth/runtime'
import { handleAgentTokenRequest, handleAgentRevokeRequest } from '@/lib/agent-auth/http'
import { reserveAgentAttempt } from '@/lib/agent-auth/rate-limit'
import { handleScopedAgentMcp } from '@/lib/agent-mcp/runtime'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { createHash } from 'node:crypto'
import { createAuthenticatedNativeDbOperations, createNativeDbOperations } from '@/lib/workspaces/native-mobile-db'
import { handleNativeLifecycle } from '@/lib/agent-mcp/native-lifecycle'
import { createNativeClientSessionStore, MAX_CLIENT_SESSIONS, NativeAuthError } from '@/lib/agent-mcp/native-client-sessions'
import { handleNativeUserRequest } from '@/lib/agent-mcp/native-user-http'
import { saveNativeResourceOwnership, resolveNativeResourceOwnership, revokeNativeResourceOwnership } from '@/lib/agent-mcp/native-resource-registry'
import { createNativeUserOperations, nativeGrantAuthorizer } from '@/lib/agent-mcp/native-user-runtime'
import { handleAuthorizedNativeConnector } from '@/lib/agent-mcp/native-machine-authority'
import { handleDurableNativeConnector } from '@/lib/agent-mcp/native-connector-runtime'
import { selectNativeConnector } from '@/lib/agent-mcp/native-control-connector'
import { nativeControlCapabilities } from '@/lib/agent-mcp/native-control-consent'
import { handleNativeControlDcr } from '@/lib/agent-mcp/native-control-dcr'
import { createAgentTokenFamily } from '@/lib/agent-auth/refresh-tokens'
import { createNativeConnectorClient } from '@/connector/core/native-connector-client'
import { nativeCatalogDigest, nativeClaimProof } from '@/connector/protocol/native-mobile-session'
import type { DbConnection } from '@/db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { loginStaff } from '@/lib/auth/login-service'
import { revokeOpaqueSession } from '@/lib/auth/session-store'
const provider = vi.hoisted(() => ({ password: vi.fn(), user: vi.fn(), refresh: vi.fn(), logout: vi.fn() }))
vi.mock('@/lib/auth/supabase-client', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/auth/supabase-client')>(), createAuthProvider: () => provider }))
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { and, eq, sql } from 'drizzle-orm'
import { readFile, lstat, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as schema from '@/db/schema'
import { handleWorkspaceBridgeRequest } from '@/lib/workspaces/bridge-protocol'
import { redeemScopedBridgePairing, resolveScopedBridgeCredential, withScopedBridgeTransaction } from '@/lib/workspaces/bridge-auth'
import { reportWorkspaceBridgeDevices, bindWorkspaceAccountDevice } from '@/lib/workspaces/bridge-inventory'
import { createWorkspaceBridge, redeemWorkspaceBridgePairing, verifyWorkspaceBridgeCredential, revokeWorkspaceBridge } from '@/lib/workspaces/bridge-credentials'
import { queueWorkspaceDeviceCheck, claimWorkspaceDeviceCheck, completeWorkspaceDeviceCheck } from '@/lib/workspaces/device-jobs'
import { withWorkspaceTransaction } from '@/lib/workspaces/transaction'
import { claimWorkspaceLaunch, checkpointWorkspaceLaunch, completeWorkspaceLaunch } from '@/lib/workspaces/launch-jobs'
import type { VerifiedWorkspacePrincipal } from '@/lib/workspaces/context'

let ownerPool: Pool, runtimePool: Pool, parallelPool: Pool, inheritedPool: Pool, machinePool: Pool, maintenancePool: Pool
let owner: ReturnType<typeof drizzle<typeof schema>>, runtime: ReturnType<typeof drizzle<typeof schema>>, parallel: ReturnType<typeof drizzle<typeof schema>>
let agentPool: Pool, agentParallelPool: Pool, inventoryPool: Pool, nativeMachinePool: Pool, nativeAuthorityPool: Pool, internalInventoryPool: Pool
let nativeControlUserPool: Pool, nativeControlMachinePool: Pool, nativeControlAuthorityPool: Pool
const endedPools = new WeakSet<Pool>()
function closePool(pool?: Pool) {
  if (!pool || endedPools.has(pool)) return Promise.resolve()
  endedPools.add(pool)
  return pool.end()
}
const principal = (suffix: string): VerifiedWorkspacePrincipal => ({ identityId: `identity-${suffix}`, issuer: 'https://auth.example.test/auth/v1', subject: `00000000-0000-4000-8000-${suffix === 'a' ? '000000000001' : '000000000002'}`, staffId: `staff-${suffix}`, applicationId: 'test-app', realm: 'staff' })

beforeAll(async () => {
  const marker = process.env.WORKSPACE_TEST_PG_MARKER
  if (!marker) throw new Error('Run node scripts/test-workspace-postgres.mjs; arbitrary database URLs are not accepted')
  const stat = await lstat(marker)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Invalid test marker')
  const value: unknown = JSON.parse(await readFile(marker, 'utf8'))
  const record = value as { kind?: unknown; directory?: unknown; pid?: unknown }
  if (record.kind !== 'affiliate-workspace-disposable-v1' || typeof record.directory !== 'string' || typeof record.pid !== 'number' || String(record.pid) !== process.env.WORKSPACE_TEST_LAUNCHER_PID) throw new Error('Not a launcher-owned test cluster')
  const root = await realpath(tmpdir()), directory = await realpath(record.directory)
  if (path.dirname(directory) !== root || !path.basename(directory).startsWith('affiliate-pgtest-') || path.dirname(await realpath(marker)) !== directory) throw new Error('Test cluster must be private temporary directory')
  const common = { host: directory, port: 5432, database: 'postgres', password: '', connectionTimeoutMillis: 5000, idleTimeoutMillis: 1000 }
  ownerPool = new Pool({ ...common, user: 'workspace_test_owner', max: 1 })
  runtimePool = new Pool({ ...common, user: 'workspace_runtime_test', max: 1 })
  parallelPool = new Pool({ ...common, user: 'workspace_runtime_test', max: 2 })
  machinePool = new Pool({ ...common, user: 'workspace_machine_test', max: 1 })
  inheritedPool = new Pool({ ...common, user: 'workspace_inherited_test', max: 1 })
  maintenancePool = new Pool({ ...common, user: 'agent_maintenance_test', max: 1 })
  inventoryPool = new Pool({ ...common, user: 'workspace_inventory_test', max: 1 })
  internalInventoryPool = new Pool({ ...common, user: 'internal_inventory_test', max: 1 })
  agentPool = new Pool({ ...common, user: 'agent_runtime_test', max: 1 })
  agentParallelPool = new Pool({ ...common, user: 'agent_runtime_test', max: 2 })
  owner = drizzle(ownerPool, { schema }); runtime = drizzle(runtimePool, { schema }); parallel = drizzle(parallelPool, { schema })
  await migrate(owner, { migrationsFolder: './drizzle' })
  await ownerPool.query('CREATE ROLE workspace_runtime_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE')
  await ownerPool.query('CREATE ROLE workspace_inherited_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('GRANT workspace_test_owner TO workspace_inherited_test')
  await ownerPool.query('CREATE ROLE workspace_machine_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE')
  await ownerPool.query('GRANT USAGE ON SCHEMA public TO workspace_machine_test')
  await ownerPool.query('GRANT EXECUTE ON FUNCTION public.workspace_bridge_verify(text,text), public.workspace_bridge_redeem(text,text,text) TO workspace_machine_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE ON workspace_devices TO workspace_machine_test')
  await ownerPool.query('GRANT SELECT, UPDATE(last_seen_at) ON workspace_bridges TO workspace_machine_test')
  await ownerPool.query('GRANT SELECT ON workspace_device_bindings TO workspace_machine_test')
  await ownerPool.query('GRANT SELECT, UPDATE ON workspace_device_jobs TO workspace_machine_test')
  await ownerPool.query('GRANT SELECT (id,workspace_id,platform,username,status,engine_provider,archived_at) ON accounts TO workspace_machine_test')
  await ownerPool.query(await readFile('scripts/workspace-inventory-staging-grants.sql', 'utf8'))
  await ownerPool.query('CREATE ROLE workspace_inventory_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('GRANT affiliate_inventory_staging TO workspace_inventory_test')
  await ownerPool.query(await readFile('scripts/internal-inventory-machine-grants.sql', 'utf8'))
  await ownerPool.query('CREATE ROLE internal_inventory_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('GRANT affiliate_internal_inventory_machine TO internal_inventory_test')
  await ownerPool.query(await readFile('scripts/agent-mcp-staging-grants.sql', 'utf8'))
  await ownerPool.query('CREATE ROLE agent_runtime_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('CREATE ROLE agent_maintenance_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('GRANT affiliate_agent_runtime_staging TO agent_runtime_test')
  await ownerPool.query('GRANT affiliate_agent_maintenance_staging TO agent_maintenance_test')
  await ownerPool.query('GRANT USAGE ON SCHEMA public, iam TO workspace_runtime_test')
  await ownerPool.query('GRANT SELECT ON workspaces, workspace_members, team_members, iam.identities, iam.principal_mappings, iam.memberships, iam.application_grants, iam.organizations, iam.applications TO workspace_runtime_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_settings, workspace_media TO workspace_runtime_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE ON workspace_bridges, workspace_devices, workspace_device_bindings, workspace_device_jobs TO workspace_runtime_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_device_account_slots TO workspace_runtime_test')
  await ownerPool.query('CREATE ROLE native_machine_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE')
  await ownerPool.query('GRANT USAGE ON SCHEMA public TO native_machine_test')
  await ownerPool.query('GRANT EXECUTE ON FUNCTION public.workspace_bridge_verify(text,text) TO native_machine_test')
  await ownerPool.query('GRANT SELECT(id, workspace_id, generation, revoked_at, credential_hash) ON workspace_bridges TO native_machine_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE ON native_mobile_sessions, native_mobile_jobs TO native_machine_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE ON native_mobile_sessions, native_mobile_jobs TO workspace_runtime_test')
  await ownerPool.query('GRANT SELECT ON agent_access_tokens, agent_token_families TO workspace_runtime_test')
  await ownerPool.query('GRANT SELECT, INSERT, UPDATE ON native_mobile_sessions, native_mobile_jobs, native_mcp_client_sessions, native_operation_consents, native_resource_ownerships, native_operation_requests TO agent_runtime_test')
  await ownerPool.query('GRANT SELECT(credential_hash) ON workspace_bridges TO agent_runtime_test')
  nativeMachinePool = new Pool({ ...common, user: 'native_machine_test', max: 2 })
  await ownerPool.query(await readFile('scripts/native-authority-staging-grants.sql', 'utf8'))
  await ownerPool.query('CREATE ROLE native_authority_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('GRANT affiliate_native_authority_staging TO native_authority_test')
  nativeAuthorityPool = new Pool({ ...common, user: 'native_authority_test', max: 1 })
  // Dedicated native-control profile: three separate logins, each restricted to its own role.
  await ownerPool.query(await readFile('scripts/native-control-staging-grants.sql', 'utf8'))
  await ownerPool.query('CREATE ROLE native_control_user_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('CREATE ROLE native_control_machine_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('CREATE ROLE native_control_authority_test LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT')
  await ownerPool.query('GRANT affiliate_native_control_user_staging TO native_control_user_test')
  await ownerPool.query('GRANT affiliate_native_control_machine_staging TO native_control_machine_test')
  await ownerPool.query('GRANT affiliate_native_control_authority_staging TO native_control_authority_test')
  nativeControlUserPool = new Pool({ ...common, user: 'native_control_user_test', max: 1 })
  nativeControlMachinePool = new Pool({ ...common, user: 'native_control_machine_test', max: 1 })
  nativeControlAuthorityPool = new Pool({ ...common, user: 'native_control_authority_test', max: 1 })
  await owner.insert(schema.iamApplications).values({ id: 'test-app', name: 'Test' })
  for (const suffix of ['a', 'b']) {
    const p = principal(suffix)
    await owner.insert(schema.iamOrganizations).values({ id: `org-${suffix}`, name: suffix })
    await owner.insert(schema.iamIdentities).values({ id: p.identityId, issuer: p.issuer, subject: p.subject, realm: 'staff', username: `staff-${suffix}`, email: `${suffix}@example.test`, state: 'provisioned' })
    await owner.insert(schema.teamMembers).values({ id: p.staffId, name: suffix, type: 'human', status: 'active' })
    await owner.insert(schema.iamMemberships).values({ organizationId: `org-${suffix}`, identityId: p.identityId })
    await owner.insert(schema.iamGrants).values({ organizationId: `org-${suffix}`, identityId: p.identityId, applicationId: p.applicationId })
    await owner.insert(schema.iamPrincipalMappings).values({ id: `mapping-${suffix}`, organizationId: `org-${suffix}`, identityId: p.identityId, applicationId: p.applicationId, realm: 'staff', staffId: p.staffId })
    await owner.insert(schema.workspaces).values({ id: `workspace-${suffix}`, organizationId: `org-${suffix}`, applicationId: p.applicationId, name: suffix })
    await owner.insert(schema.workspaceMembers).values({ workspaceId: `workspace-${suffix}`, organizationId: `org-${suffix}`, applicationId: p.applicationId, identityId: p.identityId, mappingId: `mapping-${suffix}` })
    await owner.insert(schema.workspaceSettings).values({ workspaceId: `workspace-${suffix}`, key: 'caption', value: `private-${suffix}` })
    await owner.insert(schema.workspaceMedia).values({ id: `media-${suffix}`, workspaceId: `workspace-${suffix}`, objectKey: `workspaces/workspace-${suffix}/media/test.jpg`, kind: 'photo', mime: 'image/jpeg', size: 100, state: 'ready' })
  }
})
afterAll(async () => { await Promise.all([ownerPool, runtimePool, parallelPool, inheritedPool, machinePool, maintenancePool, agentPool, agentParallelPool, inventoryPool, nativeMachinePool, nativeAuthorityPool, internalInventoryPool, nativeControlUserPool, nativeControlMachinePool, nativeControlAuthorityPool].map(closePool)) })

async function assertCleanPool() {
  const result = await runtimePool.query("SELECT current_setting('app.workspace_id', true) AS workspace")
  expect([null, '']).toContain(result.rows[0].workspace)
  expect(await runtime.select().from(schema.workspaceSettings)).toHaveLength(0)
  expect(await runtime.select().from(schema.workspaceMedia)).toHaveLength(0)
}

describe('real PostgreSQL workspace boundary', () => {
  it('persists native sessions and serializes claims with restricted bridge transactions and RLS', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'native-postgres-disposable-encryption')
    try {
      const exactBridgeId = 'native-pg-fixture0001'
      const exactToken = `wbridge_${exactBridgeId}_${'n'.repeat(43)}`
      await owner.insert(schema.workspaceBridges).values({ id: exactBridgeId, workspaceId: 'workspace-a', name: 'Native fixture', hostId: 'native-pg-host', credentialHash: createHash('sha256').update(exactToken).digest('hex') })
      const machine = drizzle(nativeMachinePool, { schema })
      const scope = { workspaceId: 'workspace-a', bridgeId: exactBridgeId, generation: 1 }
      const tools = [{ name: 'mobile_type_keys', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' }, text: { type: 'string' } }, required: ['device', 'text'] } }]
      let allowed = true
      const ops = createAuthenticatedNativeDbOperations(machine, exactToken, { scope, authorize: async (_tx, admission) => { if (!allowed || admission.authority.grantId !== 'native-grant') throw new Error('Native user grant revoked') } })
      const connector = createNativeConnectorClient({ endpoint: 'https://native.example.test/connector', credential: exactToken, binding: scope, fetch: (url, init) => handleDurableNativeConnector(new Request(url, init), { db: machine, authorize: async (_tx, admission) => { if (!allowed || admission.authority.grantId !== 'native-grant') throw new Error('Native grant revoked') } }) })
      const signal = new AbortController().signal
      const session = await connector.registerCatalog(tools, signal)
      const command = { name: 'mobile_type_keys', arguments: { device: 'synthetic-android', text: 'private native text' } }
      await ops.enqueue(session, 'native-op', command, { grantId: 'native-grant' })
      const claims = await Promise.all([connector.poll(session, signal), connector.poll(session, signal)])
      expect(claims.filter(Boolean)).toHaveLength(1)
      const proof = nativeClaimProof(claims.find(item => item !== null)!)
      await connector.checkpoint(proof, signal)
      await connector.complete(proof, { content: [{ type: 'text', text: 'private native result' }], structuredContent: { untouched: true } }, signal)
      const restarted = createAuthenticatedNativeDbOperations(machine, exactToken, { scope, authorize: async () => { if (!allowed) throw new Error('Native user grant revoked') } })
      expect(await restarted.readResult(session, 'native-op', { grantId: 'native-grant' })).toMatchObject({ status: 'completed', result: { structuredContent: { untouched: true } } })
      expect(await restarted.poll(scope, session)).toBeNull()
      await expect(machine.select().from(schema.nativeMobileJobs)).resolves.toHaveLength(0)
      await machine.transaction(async raw => {
        const tx = raw as DbConnection
        await tx.execute(sql`select set_config('app.workspace_id', 'workspace-b', true)`)
        expect(await tx.select().from(schema.nativeMobileJobs)).toHaveLength(0)
        await expect(tx.insert(schema.nativeMobileSessions).values({ id: 'forged-native-session', ...scope, catalogDigest: nativeCatalogDigest(tools), catalogEncrypted: 'forged', expiresAt: session.expiresAt })).rejects.toThrow()
      })
      await expect(machine.execute(sql`select * from iam.sessions limit 1`)).rejects.toThrow()
      const [stored] = await owner.select().from(schema.nativeMobileJobs).where(eq(schema.nativeMobileJobs.sessionId, session.sessionId))
      expect(JSON.stringify(stored)).not.toContain('private native text')
      expect(JSON.stringify(stored)).not.toContain('private native result')
      allowed = false
      await expect(restarted.readResult(session, 'native-op', { grantId: 'native-grant' })).rejects.toThrow('Native user grant revoked')
      await owner.update(schema.workspaceBridges).set({ revokedAt: new Date().toISOString(), generation: 2 }).where(eq(schema.workspaceBridges.id, exactBridgeId))
      await expect(restarted.poll(scope, session)).rejects.toThrow()
    } finally { vi.unstubAllEnvs() }
  })

  it('limits pending OAuth cleanup to expired rows and the maintenance role', async () => {
    const expired = new Date(Date.now() - 60_000).toISOString()
    const active = new Date(Date.now() + 3600_000).toISOString()
    const rows = Array.from({ length: 502 }, (_, index) => ({
      handleHash: createHash('sha256').update(`retention-fixture-${index}`).digest('hex'),
      payloadEncrypted: 'synthetic-retention-fixture',
      expiresAt: index === 501 ? active : expired,
    }))
    await owner.insert(schema.agentPendingAuthorizations).values(rows)
    try {
      await expect(runtimePool.query('SELECT public.agent_prune_pending_authorizations()')).rejects.toThrow(/permission denied/)
      await expect(machinePool.query('SELECT public.agent_prune_pending_authorizations()')).rejects.toThrow(/permission denied/)
      await owner.transaction(async tx => {
        await tx.execute(sql`set local role agent_maintenance_test`)
        for (const deleted of [500, 1, 0]) {
          const result = await tx.execute(sql`select public.agent_prune_pending_authorizations() as deleted`)
          expect(result.rows).toEqual([{ deleted }])
        }
      })
      expect(await owner.select().from(schema.agentPendingAuthorizations)).toEqual([rows[501]])

      await owner.insert(schema.agentPendingAuthorizations).values(rows[0])
      const locked = await ownerPool.connect()
      try {
        await locked.query('BEGIN')
        await locked.query('SELECT 1 FROM public.agent_pending_authorizations WHERE handle_hash = $1 FOR UPDATE', [rows[0].handleHash])
        const maintenance = await maintenancePool.connect()
        try {
          await maintenance.query('BEGIN')
          await maintenance.query("SET LOCAL lock_timeout = '500ms'")
          expect((await maintenance.query('SELECT public.agent_prune_pending_authorizations() AS deleted')).rows).toEqual([{ deleted: 0 }])
        } finally {
          await maintenance.query('ROLLBACK')
          maintenance.release()
        }
      } finally {
        await locked.query('ROLLBACK')
        locked.release()
      }
      expect((await ownerPool.query('SELECT public.agent_prune_pending_authorizations() AS deleted')).rows).toEqual([{ deleted: 1 }])
      await expect(owner.transaction(async tx => {
        await tx.execute(sql`set local role agent_maintenance_test`)
        await tx.select().from(schema.agentPendingAuthorizations)
      })).rejects.toMatchObject({ cause: { code: '42501' } })
    } finally {
      await owner.delete(schema.agentPendingAuthorizations).where(eq(schema.agentPendingAuthorizations.handleHash, rows[501].handleHash))
    }
  })

  it('shares one pre-login allocation limit across connections without exposing the counter', async () => {
    const origin = 'https://example.test'
    const params = new URLSearchParams({
      response_type: 'code', client_id: 'quota-fixture', redirect_uri: 'http://127.0.0.1/callback',
      resource: `${origin}/api/agent-mcp`, scope: 'devices:read', state: 'quota-test',
      code_challenge: createHash('sha256').update('synthetic-quota-verifier').digest('base64url'), code_challenge_method: 'S256',
    })
    const agent = drizzle(agentPool, { schema }), concurrentAgent = drizzle(agentParallelPool, { schema })
    const start = (db = agent) => handleAgentAuthorizationStart(new Request(`${origin}/api/agent-auth/authorize?${params}`), db, origin)
    for (const pool of [agentPool, machinePool, maintenancePool]) {
      await expect(pool.query('SELECT allocations FROM public.agent_pending_budget')).rejects.toMatchObject({ code: '42501' })
      await expect(pool.query('UPDATE public.agent_pending_budget SET allocations = 1')).rejects.toMatchObject({ code: '42501' })
    }
    for (const pool of [machinePool, maintenancePool]) {
      await expect(pool.query('SELECT public.agent_reserve_pending_allocation()')).rejects.toMatchObject({ code: '42501' })
    }
    expect(await owner.select().from(schema.agentPendingAuthorizations)).toHaveLength(0)
    vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-pending-budget-postgres')
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        await ownerPool.query('DELETE FROM public.agent_pending_authorizations')
        const seeded = await ownerPool.query(`INSERT INTO public.agent_pending_budget (singleton, window_start, allocations)
          VALUES (true, date_trunc('minute', statement_timestamp()), 59)
          ON CONFLICT (singleton) DO UPDATE SET window_start = excluded.window_start, allocations = 59
          RETURNING window_start::text`)
        await ownerPool.query('REVOKE INSERT ON public.agent_pending_authorizations FROM affiliate_agent_runtime_staging')
        try {
          expect((await start()).status).toBe(400)
        } finally {
          await ownerPool.query('GRANT INSERT ON public.agent_pending_authorizations TO affiliate_agent_runtime_staging')
        }
        const responses = await Promise.all([start(), start(concurrentAgent)])
        const after = await ownerPool.query("SELECT date_trunc('minute', statement_timestamp())::text AS window_start")
        if (seeded.rows[0].window_start !== after.rows[0].window_start) continue

        expect(responses.map(response => response.status).sort()).toEqual([303, 429])
        const [accepted, rejected] = responses.sort((a, b) => a.status - b.status)
        expect(accepted.headers.get('set-cookie')).toContain(`${AGENT_PENDING_COOKIE}=`)
        expect(rejected.headers.get('set-cookie')).toBeNull()
        expect(rejected.headers.get('location')).toBeNull()
        expect(rejected.headers.get('retry-after')).toBe('60')
        expect(rejected.headers.get('cache-control')).toBe('no-store')
        expect(await owner.select().from(schema.agentPendingAuthorizations)).toHaveLength(1)

        await ownerPool.query("UPDATE public.agent_pending_budget SET window_start = '2000-01-01T00:00:00Z'")
        expect((await start()).status).toBe(303)
        expect((await ownerPool.query('SELECT allocations FROM public.agent_pending_budget')).rows).toEqual([{ allocations: 1 }])
        expect(await owner.select().from(schema.agentPendingAuthorizations)).toHaveLength(2)
        return
      }
      throw new Error('Could not verify allocation within one database minute')
    } finally {
      vi.unstubAllEnvs()
      await ownerPool.query('DELETE FROM public.agent_pending_authorizations')
      await ownerPool.query('DELETE FROM public.agent_pending_budget')
    }
  })

  it('exchanges consent code, rotates/revokes credentials, and runs direct native MCP execution using staging grants', async () => {
    const runtime = drizzle(agentPool, { schema }), parallel = drizzle(agentParallelPool, { schema })
    await expect(agentPool.query('SELECT tokens_encrypted FROM iam.sessions')).rejects.toMatchObject({ code: '42501' })
    await expect(agentPool.query('SELECT id FROM public.accounts')).rejects.toMatchObject({ code: '42501' })
    await expect(agentPool.query('SELECT public.agent_prune_pending_authorizations()')).rejects.toMatchObject({ code: '42501' })
    await expect(agentPool.query('UPDATE public.workspace_devices SET name = name')).rejects.toMatchObject({ code: '42501' })
    const now = Date.now(), origin = 'https://example.test'
    vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-scoped-oauth-postgres')
    vi.stubEnv('AUTH_PROVIDER', 'supabase')
    vi.stubEnv('SUPABASE_AUTH_URL', 'https://auth.example.test')
    vi.stubEnv('SUPABASE_AUTH_PUBLIC_KEY', 'sb_publishable_test')
    vi.stubEnv('SUPABASE_AUTH_INTERNAL_URL', '')
    vi.stubEnv('SUPABASE_AUTH_INTERNAL_HOST', '')
    vi.stubEnv('AUTH_ORGANIZATION_ID', 'org-a')
    vi.stubEnv('AUTH_APPLICATION_ID', 'test-app')
    vi.stubEnv('AUTH_APP_ORIGIN', origin)
    try {
      const [previousStaff] = await owner.select({ role: schema.teamMembers.role }).from(schema.teamMembers).where(eq(schema.teamMembers.id, 'staff-a'))
      await owner.update(schema.teamMembers).set({ role: 'admin', pagePermissions: { '/accounts': 'manage' } }).where(eq(schema.teamMembers.id, 'staff-a'))
      await owner.insert(schema.workspaceBridges).values({ id: 'oauth-bridge-fixture1', workspaceId: 'workspace-a', name: 'Synthetic', hostId: 'oauth-host' })
      await owner.insert(schema.workspaceBridges).values({ id: 'oauth-other-bridge', workspaceId: 'workspace-b', name: 'Other workspace', hostId: 'oauth-other-host' })
      await owner.insert(schema.workspaceBridges).values({ id: 'oauth-retired-bridge', workspaceId: 'workspace-a', name: 'Retired fixture', hostId: 'oauth-retired-host', revokedAt: new Date(now).toISOString() })
      await owner.insert(schema.workspaceDevices).values([
        { id: 'oauth-retired-device', workspaceId: 'workspace-a', bridgeId: 'oauth-retired-bridge', serial: 'RETIRED-SERIAL', name: 'Synthetic', state: 'offline' },
        { id: 'oauth-device', workspaceId: 'workspace-a', bridgeId: 'oauth-bridge-fixture1', serial: 'PRIVATE-SERIAL', name: 'Synthetic', state: 'device', lastSeenAt: new Date(now).toISOString() },
        { id: 'oauth-unapproved-device', workspaceId: 'workspace-a', bridgeId: 'oauth-bridge-fixture1', serial: 'UNAPPROVED-SERIAL', name: 'Unapproved', state: 'device', lastSeenAt: new Date(now).toISOString() },
        { id: 'oauth-other-device', workspaceId: 'workspace-b', bridgeId: 'oauth-other-bridge', serial: 'OTHER-SERIAL', name: 'Other workspace', state: 'device', lastSeenAt: new Date(now).toISOString() },
      ])
      const verifier = 'synthetic-code-verifier-'.repeat(3)
      const authorization = { response_type: 'code', client_id: 'oauth-client', redirect_uri: 'http://127.0.0.1:54321/callback', resource: `${origin}/api/agent-mcp`, scope: 'devices:read', state: 'synthetic-state', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }
      await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => registerAgentClient(tx, principal('a'), 'workspace-a', { id: 'oauth-client', name: 'Synthetic client', redirectUris: ['http://127.0.0.1/callback'] }))
      const authorizeRequest = new Request(`${origin}/api/agent-auth/authorize?${new URLSearchParams(authorization)}`)
      await expect(stageAgentAuthorization(owner, authorizeRequest, origin, now)).rejects.toThrow(/Restricted/)
      const started = await handleAgentAuthorizationStart(authorizeRequest, runtime, origin)
      expect(started.status).toBe(303)
      expect(started.headers.get('location')).toBe(`${origin}/agent-access`)
      const pendingCookie = started.headers.get('set-cookie') ?? ''
      expect(pendingCookie).toMatch(/; Secure/i)
      expect(pendingCookie).toMatch(/; HttpOnly/i)
      expect(pendingCookie).toMatch(/; SameSite=lax/i)
      const handle = pendingCookie.split(';')[0].slice(AGENT_PENDING_COOKIE.length + 1)
      expect(handle).toMatch(/^ap1_[A-Za-z0-9_-]{43}$/)
      expect(await runtime.select().from(schema.agentPendingAuthorizations)).toHaveLength(0)
      const stored = JSON.stringify(await owner.select().from(schema.agentPendingAuthorizations))
      expect(stored).not.toContain(handle)
      expect(stored).not.toContain(authorization.state)
      const resume = { handle, sessionCookie: `sb1_${'x'.repeat(43)}`, workspaceId: 'workspace-a', origin }
      const choicesRequest = new Request(`${origin}/api/agent-access/workspaces`)
      await expect(resumeAgentAuthorization(runtime, owner, resume, now)).rejects.toThrow(/Workspace/)
      expect((await handleAgentWorkspaceChoices(choicesRequest, owner, resume.sessionCookie)).status).toBe(401)
      const staff = principal('a')
      provider.password.mockResolvedValue({ subject: staff.subject, email: 'a@example.test', emailConfirmedAt: new Date(now).toISOString(), accessToken: 'synthetic-provider-access', refreshToken: 'synthetic-provider-refresh', accessExpiresAt: new Date(now + 3600_000).toISOString() })
      provider.user.mockResolvedValue({ subject: staff.subject })
      const initialLogin = await loginStaff(owner, 'staff-a', 'synthetic-password')
      if (initialLogin.status !== 'authenticated') throw new Error('Test login failed')
      let login: Extract<Awaited<ReturnType<typeof loginStaff>>, { status: 'authenticated' }> = initialLogin
      const freshBrowserLogin = async () => {
        const next = await loginStaff(owner, 'staff-a', 'synthetic-password')
        if (next.status !== 'authenticated') throw new Error('Test relogin failed')
        login = next
        resume.sessionCookie = next.token
      }
      resume.sessionCookie = login.token
      expect(provider.password).toHaveBeenCalledExactlyOnceWith('a@example.test', 'synthetic-password')

      // Internal inventory browser pairing capabilities remain separate from general agent role.
      const inventoryBinding = { workspaceId: 'workspace-a', organizationId: 'org-a', applicationId: 'test-app', origin }
      const connectionRequest = (body?: unknown) => new Request(`${origin}/api/internal-inventory/connections`, body ? { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      const manageConnections = (body?: unknown) => handleInternalInventoryConnections(connectionRequest(body), runtime, owner, login.token, inventoryBinding)
      const [previousMembership] = await owner.select({ role: schema.iamMemberships.role }).from(schema.iamMemberships).where(and(eq(schema.iamMemberships.identityId, staff.identityId), eq(schema.iamMemberships.organizationId, 'org-a')))
      expect((await manageConnections({ action: 'create', name: 'Non-Founder admin' })).status).toBe(403)
      expect((await manageConnections()).status).toBe(403)
      await owner.update(schema.iamMemberships).set({ role: 'owner' }).where(and(eq(schema.iamMemberships.identityId, staff.identityId), eq(schema.iamMemberships.organizationId, 'org-a')))
      await freshBrowserLogin()
      expect((await manageConnections({ action: 'create', name: 'No browser grant' })).status).toBe(400)
      await ownerPool.query(await readFile('scripts/internal-inventory-browser-grants.sql', 'utf8'))
      await ownerPool.query('GRANT affiliate_internal_inventory_browser TO agent_runtime_test')
      try {
        const createdResponse = await manageConnections({ action: 'create', name: 'Browser inventory' })
        expect(createdResponse.status).toBe(200)
        const created = await createdResponse.json() as { pairing: { origin: string; bridgeId: string; code: string } }
        expect(created.pairing.origin).toBe(origin)
        const machine = drizzle(internalInventoryPool, { schema })
        const credential = await redeemScopedBridgePairing(machine, created.pairing.bridgeId, created.pairing.code)
        await withScopedBridgeTransaction(machine, credential.token, (tx, scope) => reportWorkspaceBridgeDevices(tx, scope, [{ serial: 'BROWSER-PRIVATE', name: 'Browser Android', state: 'device' }]))
        const listedResponse = await manageConnections()
        expect(listedResponse.status).toBe(200)
        const listedText = await listedResponse.text()
        expect(listedText).toContain('Browser Android')
        expect(listedText).not.toContain('BROWSER-PRIVATE')
        expect(listedText).not.toContain('credentialHash')
        expect(listedText).not.toContain('pairingHash')
        expect(listedText).not.toContain('oauth-other-bridge')
        expect((await manageConnections({ action: 'revoke', bridgeId: created.pairing.bridgeId })).status).toBe(200)
        await expect(withScopedBridgeTransaction(machine, credential.token, async () => true)).rejects.toThrow(/Credential/)
        await owner.update(schema.iamMemberships).set({ role: 'member' }).where(and(eq(schema.iamMemberships.identityId, staff.identityId), eq(schema.iamMemberships.organizationId, 'org-a')))
        expect((await manageConnections()).status).toBe(401)
        await freshBrowserLogin()
        expect((await manageConnections({ action: 'create', name: 'Demoted Founder' })).status).toBe(403)
        expect((await manageConnections({ action: 'revoke', bridgeId: created.pairing.bridgeId })).status).toBe(403)
        expect((await manageConnections()).status).toBe(403)
        await owner.update(schema.iamMemberships).set({ role: 'owner' }).where(and(eq(schema.iamMemberships.identityId, staff.identityId), eq(schema.iamMemberships.organizationId, 'org-a')))
        await freshBrowserLogin()
        const attempts = await Promise.all(Array.from({ length: 12 }, () => handleInternalInventoryConnections(connectionRequest({ action: 'create', name: 'Bounded concurrent fixture' }), parallel, owner, login.token, inventoryBinding)))
        expect(attempts.filter(response => response.status === 200).length).toBeLessThanOrEqual(9)
        expect(attempts.some(response => response.status === 429)).toBe(true)
        expect(attempts.every(response => [200, 429].includes(response.status))).toBe(true)
      } finally {
        await owner.update(schema.teamMembers).set({ pagePermissions: { '/accounts': 'manage' } }).where(eq(schema.teamMembers.id, staff.staffId))
        await ownerPool.query('REVOKE affiliate_internal_inventory_browser FROM agent_runtime_test')
        await owner.update(schema.teamMembers).set({ role: previousStaff.role }).where(eq(schema.teamMembers.id, staff.staffId))
        await owner.update(schema.iamMemberships).set({ role: previousMembership.role }).where(and(eq(schema.iamMemberships.identityId, staff.identityId), eq(schema.iamMemberships.organizationId, 'org-a')))
      }
      await freshBrowserLogin()
      provider.user.mockResolvedValueOnce({ subject: principal('b').subject })
      expect((await handleAgentWorkspaceChoices(choicesRequest, owner, login.token)).status).toBe(401)
      const choices = await handleAgentWorkspaceChoices(choicesRequest, owner, resume.sessionCookie)
      expect(choices.status).toBe(200)
      expect(await choices.json()).toEqual({ workspaces: [{ id: 'workspace-a', name: 'a' }] })
      await expect(resumeAgentAuthorization(runtime, owner, { ...resume, workspaceId: 'workspace-b' }, now)).rejects.toThrow(/Workspace/)
      const [pendingRecord] = await owner.select({ expiresAt: schema.agentPendingAuthorizations.expiresAt }).from(schema.agentPendingAuthorizations)
      await expect(resumeAgentAuthorization(runtime, owner, resume, Date.parse(pendingRecord.expiresAt))).rejects.toThrow(/Pending/)
      await owner.update(schema.agentClients).set({ active: false }).where(eq(schema.agentClients.id, 'oauth-client'))
      await expect(resumeAgentAuthorization(runtime, owner, resume, now)).rejects.toThrow(/client/)
      expect(await owner.select().from(schema.agentPendingAuthorizations)).toHaveLength(1)
      await owner.update(schema.agentClients).set({ active: true }).where(eq(schema.agentClients.id, 'oauth-client'))
      const browserPost = (body: unknown) => new Request(`${origin}/api/workspaces/workspace-a/agent-access`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const outcomes = await Promise.all([1, 2].map(() => handleAgentBrowserRequest(browserPost({ action: 'resume' }), parallel, owner, resume.sessionCookie, resume.workspaceId, origin, handle)))
      expect(outcomes.map(response => response.status).sort()).toEqual([200, 400])
      const resumed = outcomes.find(response => response.ok)!
      expect(resumed.headers.get('set-cookie')).toMatch(/Max-Age=0/i)
      expect(outcomes.find(response => !response.ok)?.headers.get('set-cookie')).toBeNull()
      expect(await owner.select().from(schema.agentPendingAuthorizations)).toHaveLength(0)
      const consent = await resumed.json() as { id: string; confirmation: string }
      const approved = await handleAgentBrowserRequest(browserPost({ action: 'decide', consentId: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['oauth-device'] }), runtime, owner, resume.sessionCookie, resume.workspaceId, origin)
      expect(approved.status).toBe(200)
      const callback = new URL((await approved.json()).callbackUrl)
      expect(callback.searchParams.get('state')).toBe(authorization.state)
      const code = callback.searchParams.get('code')
      if (!code) throw new Error('Authorization code missing from callback')
      const tokenResponse = await handleAgentTokenRequest(new Request(`${origin}/api/agent-auth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: 'oauth-client', redirect_uri: authorization.redirect_uri, resource: authorization.resource, code_verifier: verifier }) }), runtime, origin)
      expect(tokenResponse.status).toBe(200)
      const oauth = await tokenResponse.json() as { access_token: string; refresh_token: string }
      const token = { accessToken: oauth.access_token, refreshToken: oauth.refresh_token }
      expect(await readAgentCredentialDevices(runtime, origin, token.accessToken, now)).toEqual([{ deviceId: 'oauth-device', name: 'Synthetic', online: true }])

      const [grant] = await owner.select().from(schema.agentDelegations).where(eq(schema.agentDelegations.clientId, 'oauth-client'))
      const launch = { id: 'launch-schema-fixture', workspaceId: 'workspace-a', delegationId: grant.id, deviceId: 'oauth-device', operationId: 'operation-1', bridgeGeneration: 1 }
      await expect(owner.insert(schema.workspaceLaunchJobs).values({ ...launch, deviceId: 'oauth-unapproved-device' })).rejects.toMatchObject({ cause: { code: '23503' } })
      await expect(owner.insert(schema.workspaceLaunchJobs).values({ ...launch, status: 'dispatch_authorized' })).rejects.toMatchObject({ cause: { code: '23514' } })
      await owner.insert(schema.workspaceLaunchJobs).values(launch)
      await expect(owner.insert(schema.workspaceLaunchJobs).values({ ...launch, id: 'second-launch-fixture', operationId: 'operation-2' })).rejects.toMatchObject({ cause: { code: '23505' } })
      await expect(runtimePool.query('SELECT id FROM public.workspace_launch_jobs')).rejects.toMatchObject({ code: '42501' })
      await expect(inventoryPool.query('SELECT id FROM public.workspace_launch_jobs')).rejects.toMatchObject({ code: '42501' })

      const scope = { workspaceId: 'workspace-a', bridgeId: 'oauth-bridge-fixture1', generation: 1 }
      const machine = drizzle(machinePool, { schema })
      await ownerPool.query('GRANT SELECT, UPDATE ON public.workspace_launch_jobs TO workspace_machine_test')
      try {
        const machineContext = <T>(run: (tx: Parameters<Parameters<typeof machine.transaction>[0]>[0]) => Promise<T>) => machine.transaction(async tx => {
          await tx.execute(sql`select set_config('app.workspace_id', 'workspace-a', true)`)
          return run(tx)
        })
        const clock = () => now
        const check = vi.fn(async () => {})
        const claim = await machineContext(tx => claimWorkspaceLaunch(tx, scope, launch.id, check, clock))
        if (!claim) throw new Error('Expected a launch claim')
        expect(await machineContext(tx => claimWorkspaceLaunch(tx, scope, launch.id, check, clock))).toBeNull()
        await expect(machineContext(tx => checkpointWorkspaceLaunch(tx, scope, { ...claim, serial: 'OTHER' }, true, check, clock))).rejects.toThrow('proof mismatch')
        await expect(machineContext(tx => checkpointWorkspaceLaunch(tx, scope, claim, true, check, () => Date.parse(claim.expiresAt)))).rejects.toThrow('checkpoint unavailable')
        check.mockRejectedValueOnce(new Error('Fixture authority withdrawn'))
        await expect(machineContext(tx => checkpointWorkspaceLaunch(tx, scope, claim, true, check, clock))).rejects.toThrow('authority withdrawn')
        expect(await machineContext(tx => checkpointWorkspaceLaunch(tx, scope, claim, true, check, clock))).toEqual({ ok: true })
        await expect(machineContext(tx => checkpointWorkspaceLaunch(tx, scope, claim, true, check, clock))).rejects.toThrow('checkpoint unavailable')
        for (let attempt = 0; attempt < 2; attempt++) {
          expect(await machineContext(tx => completeWorkspaceLaunch(tx, scope, claim, 'foreground_verified', clock))).toEqual({ status: 'foreground_verified' })
        }
        const [target] = await owner.select().from(schema.workspaceDevices).where(eq(schema.workspaceDevices.id, launch.deviceId))
        expect(target.activeJobId).toBeNull()
      } finally {
        await ownerPool.query('REVOKE SELECT, UPDATE ON public.workspace_launch_jobs FROM workspace_machine_test')
      }

      // Control OAuth flow with direct consent return path and 24h max TTL.
      const controlRequest = { ...authorization, resource: `${origin}/api/agent-mcp/native`, scope: AGENT_CONTROL_SCOPE }
      const controlStart = new Request(`${origin}/api/agent-auth/authorize?${new URLSearchParams(controlRequest)}`)
      expect((await handleAgentAuthorizationStart(controlStart, runtime, origin)).status).toBe(400)
      const controlStarted = await handleAgentAuthorizationStart(controlStart, runtime, origin, AGENT_CONTROL_SCOPE)
      expect(controlStarted.status).toBe(303)
      expect(controlStarted.headers.get('location')).toBe(`${origin}/agent-access/native`)
      const controlHandle = (controlStarted.headers.get('set-cookie') ?? '').split(';')[0].slice(AGENT_NATIVE_PENDING_COOKIE.length + 1)
      const controlResumed = await handleAgentBrowserRequest(browserPost({ action: 'resume' }), runtime, owner, login.token, 'workspace-a', origin, controlHandle, AGENT_CONTROL_SCOPE)
      expect(controlResumed.status).toBe(200)
      const controlConsent = await controlResumed.json() as { id: string; confirmation: string; scope: string }
      expect(controlConsent.scope).toBe(AGENT_CONTROL_SCOPE)
      const approveControl = (deviceIds: string[]) => handleAgentBrowserRequest(browserPost({ action: 'decide', consentId: controlConsent.id, confirmation: controlConsent.confirmation, decision: 'approved', deviceIds }), runtime, owner, login.token, 'workspace-a', origin, undefined, AGENT_CONTROL_SCOPE)
      expect((await approveControl(['oauth-device', 'oauth-device'])).status).toBe(400)
      const picker = await handleAgentBrowserRequest(new Request(`${origin}/api/workspaces/workspace-a/agent-access`), runtime, owner, login.token, 'workspace-a', origin, undefined, AGENT_CONTROL_SCOPE)
      expect(picker.status).toBe(200)
      const choicesForControl = (await picker.json()).devices as Array<{ id: string; name: string }>
      expect(choicesForControl).toContainEqual({ id: 'oauth-device', name: 'Synthetic' })
      expect(choicesForControl.map(device => device.id)).not.toContain('oauth-retired-device')
      expect((await approveControl(['oauth-retired-device'])).status).toBe(400)
      // Without Founder or canManageDeviceConnections grant, devices:control consent must be rejected.
      expect((await approveControl(['oauth-device'])).status).toBe(400)
      await owner.update(schema.teamMembers).set({ accountLevel: 'admin', canManageDeviceConnections: true }).where(eq(schema.teamMembers.id, 'staff-a'))
      const controlApproved = await approveControl(['oauth-device'])
      expect(controlApproved.status).toBe(200)
      const controlCallback = new URL((await controlApproved.json()).callbackUrl)
      expect(controlCallback.searchParams.get('state')).toBe(authorization.state)
      const controlCode = controlCallback.searchParams.get('code')
      if (!controlCode) throw new Error('Expected control consent code')
      const [control] = await owner.select({ delegationId: schema.agentDelegations.id, expiresAt: schema.agentDelegations.expiresAt }).from(schema.agentDelegations).where(eq(schema.agentDelegations.scope, AGENT_CONTROL_SCOPE))
      const controlExchange = { kind: 'code' as const, token: controlCode, clientId: authorization.client_id, redirectUri: authorization.redirect_uri, resource: controlRequest.resource, verifier }
      await expect(exchangeAgentCredential(runtime, origin, controlExchange, now)).rejects.toThrow('Invalid resource')
      await expect(exchangeAgentCredential(runtime, origin, { ...controlExchange, resource: authorization.resource }, now)).rejects.toThrow('Invalid grant')
      const controlResponse = await handleAgentTokenRequest(new Request(`${origin}/api/agent-auth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: controlCode, client_id: authorization.client_id, redirect_uri: authorization.redirect_uri, resource: controlRequest.resource, code_verifier: verifier }),
      }), runtime, origin, AGENT_CONTROL_SCOPE)
      expect(controlResponse.status).toBe(200)
      const controlBody = await controlResponse.json() as { access_token: string; refresh_token: string; scope: string; expires_in: number }
      expect(controlBody.scope).toBe(AGENT_CONTROL_SCOPE)
      expect(controlBody.expires_in).toBeGreaterThan(0)
      expect(controlBody.expires_in).toBeLessThanOrEqual(AGENT_ACCESS_TTL_MS / 1000)
      const controlToken = { accessToken: controlBody.access_token, refreshToken: controlBody.refresh_token, expiresAt: control.expiresAt }
      await expect(readAgentCredentialDevices(runtime, origin, controlToken.accessToken, now)).rejects.toThrow('Delegation unavailable')
      const refreshedControl = await exchangeAgentCredential(runtime, origin, { kind: 'refresh', token: controlToken.refreshToken, clientId: authorization.client_id, resource: controlRequest.resource }, now + 1, AGENT_CONTROL_SCOPE)
      expect(refreshedControl.scope).toBe(AGENT_CONTROL_SCOPE)
      expect(Date.parse(refreshedControl.expiresAt)).toBeLessThanOrEqual(Date.parse(controlToken.expiresAt))

      // Direct native MCP execution, resource registry RLS, session continuity across rotated tokens, and termination.
      {
        const bridgeId = 'oauth-bridge-fixture1'
        const binding = { workspaceId: 'workspace-a', bridgeId, generation: 1 }
        await owner.update(schema.workspaceBridges).set({ credentialHash: 'e'.repeat(64) }).where(eq(schema.workspaceBridges.id, bridgeId))
        const tools = [{ name: 'mobile_type_keys', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' }, text: { type: 'string' } }, required: ['device', 'text'] } }]
        const capabilities = nativeControlCapabilities({ platform: 'win32', cwd: 'C:\\native-private' })
        const check = nativeGrantAuthorizer(origin, capabilities)
        const transaction = <T>(run: (tx: DbConnection) => Promise<T>) => withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => run(tx))
        const native = createNativeDbOperations({ scope: binding, transaction, authorize: check, now: () => now + 2 })
        const session = await native.registerCatalog(binding, tools, nativeCatalogDigest(tools))
        const user = await createNativeUserOperations({ db: runtime, token: refreshedControl.accessToken, origin, session, capabilities, now: () => now + 2 })
        expect((await user.listTools()).map(tool => tool.name)).toEqual(['mobile_type_keys'])
        await user.enqueue('native-user-op', { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'native-user-text' } })
        await expect(user.enqueue('bad-native-target', { name: 'mobile_type_keys', arguments: { device: 'UNAPPROVED-SERIAL', text: 'do not send' } })).rejects.toThrow('not delegated')
        const job = (await native.poll(binding, session))!
        await native.checkpoint(binding, nativeClaimProof(job))
        await native.complete(binding, nativeClaimProof(job), { content: [{ type: 'text', text: 'native-user-result' }], structuredContent: { intact: true } })
        expect(await user.readResult('native-user-op')).toMatchObject({ status: 'completed', result: { structuredContent: { intact: true } } })

        const clientSessions = createNativeClientSessionStore(runtime, origin)
        const issuedClient = await clientSessions.issue(refreshedControl.accessToken, session)
        expect(await createNativeClientSessionStore(runtime, origin).resolve(refreshedControl.accessToken, issuedClient.handle)).toMatchObject({ clientSessionId: issuedClient.clientSessionId, connectorSession: session })
        expect(await clientSessions.resolve(refreshedControl.accessToken, `nmcp_${'x'.repeat(43)}`)).toBeNull()
        // Same delegation's rotated/alternate access token continues resolving the same MCP session handle.
        const alternateToken = `agt1_${'z'.repeat(43)}`
        await owner.insert(schema.agentAccessTokens).values({ id: 'alternate-native-session-token', workspaceId: 'workspace-a', delegationId: control.delegationId, tokenHash: createHash('sha256').update(alternateToken).digest('hex'), expiresAt: control.expiresAt })
        expect(await clientSessions.resolve(alternateToken, issuedClient.handle)).toMatchObject({ clientSessionId: issuedClient.clientSessionId })
        await expect(clientSessions.resolve(refreshedControl.accessToken, issuedClient.handle, Date.parse(control.expiresAt) + 1)).rejects.toThrow(NativeAuthError)
        const [storedClient] = await owner.select().from(schema.nativeMcpClientSessions).where(eq(schema.nativeMcpClientSessions.id, issuedClient.clientSessionId))
        expect(storedClient.handleHash).not.toContain(issuedClient.handle)
        expect(JSON.stringify(storedClient)).not.toContain(refreshedControl.accessToken)

        // Resource registry & role privilege boundary checks.
        {
          const operation = { operationId: 'native-registry-op', session, command: { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'registry phrase' } }, authority: { principal: principal('a'), delegationId: control.delegationId, tokenHash: createHash('sha256').update(refreshedControl.accessToken).digest('hex'), clientSessionId: issuedClient.clientSessionId } }
          const resources = { ...session, devices: ['PRIVATE-SERIAL'], hostInventory: true, cloudAccount: true, cloudAllocation: true, cloudDevices: [], recordingDevices: ['PRIVATE-SERIAL'], extensions: [], files: [], allowWorkspaceFiles: true, cwd: 'C:\\native-private', platform: 'win32' as const }
          await transaction(tx => saveNativeResourceOwnership(tx, principal('a'), operation, resources, now + 2))
          expect(await transaction(tx => resolveNativeResourceOwnership(tx, operation, now + 2))).toEqual(resources)
          await transaction(tx => revokeNativeResourceOwnership(tx, principal('a'), operation, now + 2))
          await expect(transaction(tx => resolveNativeResourceOwnership(tx, operation, now + 2))).rejects.toThrow(/revoked/)
          await expect(nativeMachinePool.query('SELECT * FROM native_operation_consents')).rejects.toThrow(/permission denied/)
          await expect(nativeMachinePool.query('SELECT * FROM native_resource_ownerships')).rejects.toThrow(/permission denied/)
          await expect(nativeMachinePool.query('SELECT * FROM agent_access_tokens')).rejects.toThrow(/permission denied/)
          await expect(nativeAuthorityPool.query('SELECT * FROM iam.sessions')).rejects.toThrow(/permission denied/)
          await expect(nativeAuthorityPool.query('SELECT * FROM accounts')).rejects.toThrow(/permission denied/)
          await expect(nativeAuthorityPool.query('UPDATE native_resource_ownerships SET revoked_at = revoked_at')).rejects.toThrow(/permission denied/)
          await expect(nativeAuthorityPool.query('SELECT public.agent_credential_context($1,$2)', ['access', 'a'.repeat(64)])).rejects.toThrow(/permission denied/)
          expect(await drizzle(agentPool, { schema }).select().from(schema.nativeResourceOwnerships)).toHaveLength(0)
        }

        // Real SDK client direct execution (reviewOperations: false), idempotency, conflict rejection, and DELETE termination.
        const sdkNative = new Client({ name: 'native-durable-sdk-test', version: '1' })
        const nativeRequests: Request[] = []
        let sdkHandle: string | null = null
        let sdkTransport: StreamableHTTPClientTransport | undefined
        const nativeHttp = (request: Request) => handleNativeLifecycle(request, { origin, store: clientSessions, selectConnector: async () => session, dispatch: req => handleNativeUserRequest(req, { db: runtime, origin, resolveSession: (incoming, token) => clientSessions.resolve(token, incoming.headers.get('mcp-session-id') ?? ''), capabilities, reviewOperations: false, timeoutMs: 5000, pollMs: 10 }) })
        try {
          sdkTransport = new StreamableHTTPClientTransport(new URL(`${origin}/api/native-internal`), {
            requestInit: { headers: { Authorization: `Bearer ${refreshedControl.accessToken}` } },
            fetch: async (url, init) => {
              const request = new Request(url, init)
              nativeRequests.push(request.clone())
              const response = await nativeHttp(request)
              sdkHandle ??= response.headers.get('mcp-session-id')
              return response
            },
          })
          await sdkNative.connect(sdkTransport)
          expect((await sdkNative.listTools()).tools.map(tool => tool.name)).toEqual(['mobile_type_keys'])
          const call = sdkNative.callTool({ name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'native-sdk-text' } })
          const finish = (async () => {
            for (let i = 0; i < 100; i++) {
              const claim = await native.poll(binding, session)
              if (claim) {
                await native.checkpoint(binding, nativeClaimProof(claim))
                await native.complete(binding, nativeClaimProof(claim), { content: [{ type: 'text', text: 'native-sdk-result' }], structuredContent: { intact: true } })
                return
              }
              await new Promise(resolve => setTimeout(resolve, 10))
            }
            throw new Error('Expected native SDK job')
          })()
          const [result] = await Promise.all([call, finish])
          expect(result.content).toEqual([{ type: 'text', text: 'native-sdk-result' }])
          expect(result.structuredContent).toEqual({ intact: true })
          let repeated: Request | undefined
          for (const recorded of nativeRequests) {
            if (recorded.method !== 'POST' || !recorded.body) continue
            const body: unknown = await recorded.clone().json()
            if (body && typeof body === 'object' && 'method' in body && body.method === 'tools/call') repeated = recorded
          }
          if (!repeated) throw new Error('Expected captured native SDK request')
          const [before] = await owner.select({ count: sql<number>`count(*)::int` }).from(schema.nativeMobileJobs).where(eq(schema.nativeMobileJobs.sessionId, session.sessionId))
          const same = await nativeHttp(repeated.clone())
          expect(same.status).toBe(200)
          expect((await same.json()).result.structuredContent).toEqual({ intact: true })
          const conflicting = await repeated.clone().json()
          conflicting.params.arguments.text = 'changed-input-for-same-invocation'
          const conflict = await nativeHttp(new Request(repeated.url, { method: 'POST', headers: repeated.headers, body: JSON.stringify(conflicting) }))
          expect((await conflict.json()).result.isError).toBe(true)
          const [after] = await owner.select({ count: sql<number>`count(*)::int` }).from(schema.nativeMobileJobs).where(eq(schema.nativeMobileJobs.sessionId, session.sessionId))
          expect(after.count).toBe(before.count)
          expect(await native.poll(binding, session)).toBeNull()
          if (!sdkHandle) throw new Error('Expected initialize to issue session')
          const clientBinding = await clientSessions.resolve(refreshedControl.accessToken, sdkHandle)
          if (!clientBinding) throw new Error('Expected resolved SDK session')
          const boundUser = await createNativeUserOperations({ db: runtime, token: refreshedControl.accessToken, origin, session, clientSessionId: clientBinding.clientSessionId, capabilities, now: () => now + 2 })
          await boundUser.enqueue('terminate-before-dispatch', { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'must not execute' } })
          const pending = (await native.poll(binding, session))!
          await sdkTransport.terminateSession()
          expect(await clientSessions.resolve(refreshedControl.accessToken, sdkHandle)).toBeNull()
          await expect(native.checkpoint(binding, nativeClaimProof(pending))).rejects.toThrow('client session revoked')
          await expect(boundUser.enqueue('after-terminate', { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'must not execute' } })).rejects.toThrow('client session revoked')
        } finally { await sdkNative.close() }

        const hash = createHash('sha256').update(refreshedControl.accessToken).digest('hex')
        await owner.update(schema.agentAccessTokens).set({ revokedAt: new Date(now + 3).toISOString() }).where(eq(schema.agentAccessTokens.tokenHash, hash))
        await expect(clientSessions.resolve(refreshedControl.accessToken, issuedClient.handle)).rejects.toThrow(NativeAuthError)
        await expect(user.listTools()).rejects.toThrow('credential unavailable')
        await expect(user.readResult('native-user-op')).rejects.toThrow('credential revoked')
        await expect(user.enqueue('revoked-native-op', { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'do not send' } })).rejects.toThrow('credential revoked')
        await owner.update(schema.agentAccessTokens).set({ revokedAt: null }).where(eq(schema.agentAccessTokens.tokenHash, hash))
        await clientSessions.revoke(refreshedControl.accessToken, issuedClient.handle)
        expect(await clientSessions.resolve(refreshedControl.accessToken, issuedClient.handle)).toBeNull()
        const budgetHandles = []
        for (let i = 0; i <= MAX_CLIENT_SESSIONS; i++) budgetHandles.push(await clientSessions.issue(refreshedControl.accessToken, session))
        // The oldest made room instead of the newest being refused.
        expect(await clientSessions.resolve(refreshedControl.accessToken, budgetHandles[0].handle)).toBeNull()
        expect(await clientSessions.resolve(refreshedControl.accessToken, budgetHandles[MAX_CLIENT_SESSIONS].handle)).not.toBeNull()
        for (const issued of budgetHandles.slice(1)) await clientSessions.revoke(refreshedControl.accessToken, issued.handle)
      }

      // Read-only agent MCP endpoint stays isolated from control tokens and enforces origin/auth.
      const sdk = new Client({ name: 'synthetic-authorized-sdk', version: '1' })
      try {
        await sdk.connect(new StreamableHTTPClientTransport(new URL(`${origin}/api/agent-mcp`), { fetch: async (url, init) => handleScopedAgentMcp(new Request(url, init), runtime, origin), requestInit: { headers: { Authorization: `Bearer ${token.accessToken}` } } }))
        expect((await sdk.listTools()).tools.map(tool => tool.name)).toEqual(['list_devices'])
        const result = await sdk.callTool({ name: 'list_devices', arguments: {} })
        expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ devices: [{ deviceId: 'oauth-device', name: 'Synthetic', online: true }] }) }])
        expect((await sdk.callTool({ name: 'list_devices', arguments: { workspaceId: 'workspace-b' } })).isError).toBe(true)
      } finally { await sdk.close() }
      const deniedOrigin = await handleScopedAgentMcp(new Request(`${origin}/api/agent-mcp`, { method: 'POST', headers: { Origin: 'https://other.test', Authorization: `Bearer ${token.accessToken}` }, body: '{}' }), runtime, origin)
      expect(deniedOrigin.status).toBe(403)
      const unauthorized = await handleScopedAgentMcp(new Request(`${origin}/api/agent-mcp`, { method: 'POST', body: '{}' }), runtime, origin)
      expect(unauthorized.status).toBe(401)
      expect(unauthorized.headers.get('www-authenticate')).toContain('oauth-protected-resource')
      expect(await runtime.select().from(schema.agentAccessTokens)).toHaveLength(0)
      await withWorkspaceTransaction(runtime, principal('b'), 'workspace-b', async tx => { expect(await tx.select().from(schema.agentDelegations)).toHaveLength(0) })
      await owner.update(schema.agentClients).set({ active: false }).where(eq(schema.agentClients.id, 'oauth-client'))
      await expect(readAgentCredentialDevices(runtime, origin, token.accessToken, now)).rejects.toThrow()
      await owner.update(schema.agentClients).set({ active: true }).where(eq(schema.agentClients.id, 'oauth-client'))
      const refresh = { kind: 'refresh' as const, token: token.refreshToken, clientId: 'oauth-client', resource: authorization.resource }
      const results = await Promise.allSettled([1, 2].map(() => exchangeAgentCredential(parallel, origin, refresh, now)))
      expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
      const winner = results.find(result => result.status === 'fulfilled')
      if (winner?.status !== 'fulfilled') throw new Error('Rotation missing')
      await expect(readAgentCredentialDevices(runtime, origin, winner.value.accessToken, now)).rejects.toThrow()
      const revoked = await handleAgentRevokeRequest(new Request(`${origin}/api/agent-auth/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: 'oauth-client', token: winner.value.accessToken }) }), runtime, origin)
      expect(revoked.status).toBe(200)
      await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', async tx => {
        for (let index = 0; index < 10; index++) expect(await reserveAgentAttempt(tx, 'workspace-a', 'rate-test-client', 'consent', now)).toBe(true)
        expect(await reserveAgentAttempt(tx, 'workspace-a', 'rate-test-client', 'consent', now)).toBe(false)
      })
      await revokeOpaqueSession(owner, login.token)
      expect((await handleAgentWorkspaceChoices(choicesRequest, owner, login.token)).status).toBe(401)
      expect((await handleAgentBrowserRequest(new Request(`${origin}/api/workspaces/workspace-a/agent-access`), runtime, owner, login.token, resume.workspaceId, origin)).status).toBe(401)
      const result = await agentPool.query("SELECT current_setting('app.workspace_id', true) AS workspace")
      expect([null, '']).toContain(result.rows[0].workspace)
    } finally {
      await owner.delete(schema.workspaceDevices).where(eq(schema.workspaceDevices.id, 'oauth-other-device'))
      await owner.delete(schema.workspaceBridges).where(eq(schema.workspaceBridges.id, 'oauth-other-bridge'))
      await ownerPool.query("DELETE FROM workspace_settings WHERE workspace_id = 'workspace-a' AND key LIKE 'agent-rate:%'")
      vi.unstubAllEnvs()
      vi.resetAllMocks()
    }
  })

  it('uses non-owner/non-BYPASSRLS runtime and denies unscoped reads/writes', async () => {
    const result = await runtimePool.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')
    expect(result.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false })
    await assertCleanPool()
    await expect(runtime.insert(schema.workspaceSettings).values({ workspaceId: 'workspace-a', key: 'unscoped', value: 'no' })).rejects.toThrow()
  })

  it('reuses the same pool connection for A then B without carrying tenant context', async () => {
    for (const suffix of ['a', 'b', 'a']) {
      await withWorkspaceTransaction(runtime, principal(suffix), `workspace-${suffix}`, async tx => {
        expect((await tx.select().from(schema.workspaceSettings)).map(row => row.value)).toEqual([`private-${suffix}`])
        expect((await tx.select().from(schema.workspaceMedia)).map(row => row.id)).toEqual([`media-${suffix}`])
      })
      await assertCleanPool()
    }
  })

  it('rejects cross-workspace writes and clears local context on transaction rollback', async () => {
    await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', async tx => {
      await tx.insert(schema.workspaceSettings).values({ workspaceId: 'workspace-b', key: 'cross-write', value: 'deny' })
    })).rejects.toThrow()
    await assertCleanPool()
    await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', async tx => {
      await tx.insert(schema.workspaceSettings).values({ workspaceId: 'workspace-a', key: 'rolled-back', value: 'temporary' })
      throw new Error('rollback test')
    })).rejects.toThrow('rollback test')
    expect(await owner.select().from(schema.workspaceSettings).where(eq(schema.workspaceSettings.key, 'rolled-back'))).toHaveLength(0)
    await assertCleanPool()
  })

  it('keeps concurrent transactions on separate pool connections isolated', async () => {
    await Promise.all(['a', 'b'].map(suffix => withWorkspaceTransaction(parallel, principal(suffix), `workspace-${suffix}`, async tx => {
      await tx.execute(sql`select pg_sleep(0.05)`)
      expect((await tx.select().from(schema.workspaceSettings)).map(row => row.workspaceId)).toEqual([`workspace-${suffix}`])
      await tx.execute(sql`select pg_sleep(0.05)`)
      expect((await tx.select().from(schema.workspaceMedia)).map(row => row.workspaceId)).toEqual([`workspace-${suffix}`])
    })))
  })

  it('rechecks grants and rejects unauthorized workspace and privileged runtime roles', async () => {
    await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-b', async () => true)).rejects.toThrow(/ditolak/)
    await owner.update(schema.iamGrants).set({ active: false }).where(eq(schema.iamGrants.identityId, principal('a').identityId))
    await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', async () => true)).rejects.toThrow(/ditolak/)
    await owner.update(schema.iamGrants).set({ active: true }).where(eq(schema.iamGrants.identityId, principal('a').identityId))
    await expect(withWorkspaceTransaction(owner, principal('a'), 'workspace-a', async () => true)).rejects.toThrow(/non-superuser/)
    await expect(withWorkspaceTransaction(drizzle(inheritedPool, { schema }), principal('a'), 'workspace-a', async () => true)).rejects.toThrow(/pemilik/)
    await assertCleanPool()
  })

  it('serializes two accounts on the same device and fences stale claims without automatic lease takeover', async () => {
    const now = Date.now(), scope = { workspaceId: 'workspace-a', bridgeId: 'bridge-a', generation: 1 }
    await owner.update(schema.teamMembers).set({ pagePermissions: { '/accounts': 'manage' }, accountLevel: 'user' }).where(eq(schema.teamMembers.id, principal('a').staffId))
    await owner.insert(schema.workspaceBridges).values({ id: 'bridge-a', workspaceId: 'workspace-a', name: 'Office', hostId: 'unique-host-a' })
    await owner.insert(schema.workspaceDevices).values({ id: 'device-a', workspaceId: 'workspace-a', bridgeId: 'bridge-a', serial: 'SERIAL-A', name: 'Android', state: 'device', lastSeenAt: new Date(now).toISOString() })
    await owner.insert(schema.accounts).values([{ id: 'device-account-1', workspaceId: 'workspace-a', platform: 'tiktok', username: 'device-user-1', automateTool: 'mobile-mcp' }, { id: 'device-account-2', workspaceId: 'workspace-a', platform: 'tiktok', username: 'device-user-2', automateTool: 'mobile-mcp' }])
    await owner.insert(schema.workspaceDeviceBindings).values([{ workspaceId: 'workspace-a', accountId: 'device-account-1', deviceId: 'device-a' }, { workspaceId: 'workspace-a', accountId: 'device-account-2', deviceId: 'device-a' }])
    await ownerPool.query('GRANT SELECT (id,workspace_id,platform,username,status,engine_provider,archived_at) ON accounts TO workspace_runtime_test')
    const queue = (id: string) => withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => queueWorkspaceDeviceCheck(tx, principal('a'), 'workspace-a', id, now))
    const a = await queue('device-account-1'), b = await queue('device-account-2')
    const claims = await Promise.all([a, b].map(job => withWorkspaceTransaction(parallel, principal('a'), 'workspace-a', tx => claimWorkspaceDeviceCheck(tx, scope, job.jobId, now))))
    expect(claims.filter(Boolean)).toHaveLength(1)
    const claim = claims.find(value => value !== null)!
    const remaining = claim.jobId === a.jobId ? b : a
    const observed = claim.jobId === a.jobId ? 'device-user-1' : 'device-user-2'
    await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => completeWorkspaceDeviceCheck(tx, scope, { jobId: claim.jobId, claimToken: claim.claimToken, fence: claim.fence + 1, serial: 'SERIAL-A', outcome: 'observed', observedUsername: observed }, now))).rejects.toThrow(/tidak cocok/)
    const input = { jobId: claim.jobId, claimToken: claim.claimToken, fence: claim.fence, serial: 'SERIAL-A', outcome: 'observed' as const, observedUsername: observed }
    expect(await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => completeWorkspaceDeviceCheck(tx, scope, input, now))).toEqual({ status: 'matched' })
    expect(await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => completeWorkspaceDeviceCheck(tx, scope, input, now))).toEqual({ status: 'matched' })
    const next = await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => claimWorkspaceDeviceCheck(tx, scope, remaining.jobId, now))
    expect(next?.fence).toBe(claim.fence + 1)
    if (!next) throw new Error('Missing next claim')
    expect(await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => completeWorkspaceDeviceCheck(tx, scope, { jobId: next.jobId, claimToken: next.claimToken, fence: next.fence, serial: next.serial, outcome: 'needs_action' }, now + 120_001))).toEqual({ status: 'unknown' })
    expect((await owner.select().from(schema.workspaceDevices).where(eq(schema.workspaceDevices.id, 'device-a')))[0].activeJobId).toBe(next.jobId)
    const cross = await withWorkspaceTransaction(runtime, principal('b'), 'workspace-b', tx => tx.select().from(schema.workspaceDevices))
    expect(cross).toHaveLength(0)
  })

  it('stores pairing/bridge secrets hashed and revokes authenticated generation without reusing old credentials', async () => {
    const created = await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => createWorkspaceBridge(tx, principal('a'), 'workspace-a', 'New office'))
    const paired = await redeemWorkspaceBridgePairing(owner, created.id, created.code)
    const stored = (await owner.select().from(schema.workspaceBridges).where(eq(schema.workspaceBridges.id, created.id)))[0]
    expect(JSON.stringify(stored)).not.toContain(paired.token)
    expect(JSON.stringify(stored)).not.toContain(created.code)
    expect(await verifyWorkspaceBridgeCredential(owner, paired.token)).toEqual({ workspaceId: 'workspace-a', bridgeId: created.id, generation: 1 })
    await expect(redeemWorkspaceBridgePairing(owner, created.id, created.code)).rejects.toThrow(/pairing/)
    const scope = { workspaceId: 'workspace-a', bridgeId: created.id, generation: 1 }
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => reportWorkspaceBridgeDevices(tx, scope, [{ serial: 'REAL-SERIAL', name: 'Android office', state: 'device' }]))
    const [device] = await owner.select().from(schema.workspaceDevices).where(eq(schema.workspaceDevices.bridgeId, created.id))
    expect(device.serial).toBe('REAL-SERIAL')
    await owner.insert(schema.accounts).values({ id: 'inventory-account', workspaceId: 'workspace-a', platform: 'shopee', username: 'inventory-user', automateTool: 'mobile-mcp' })
    expect(await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => bindWorkspaceAccountDevice(tx, principal('a'), 'workspace-a', 'inventory-account', device.id))).toEqual({ revision: 1 })
    await expect(withWorkspaceTransaction(runtime, principal('b'), 'workspace-b', tx => bindWorkspaceAccountDevice(tx, principal('b'), 'workspace-b', 'inventory-account', device.id))).rejects.toThrow()
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => reportWorkspaceBridgeDevices(tx, scope, []))
    expect((await owner.select().from(schema.workspaceDevices).where(eq(schema.workspaceDevices.id, device.id)))[0].state).toBe('offline')
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => revokeWorkspaceBridge(tx, principal('a'), 'workspace-a', created.id))
    expect(await verifyWorkspaceBridgeCredential(owner, paired.token)).toBeNull()
    await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => reportWorkspaceBridgeDevices(tx, scope, [{ serial: 'REAL-SERIAL', name: 'forged return', state: 'device' }]))).rejects.toThrow(/generation/)
  })

  it('authenticates a machine through narrow functions without owning tables or reading other workspace credentials', async () => {
    const created = await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => createWorkspaceBridge(tx, principal('a'), 'workspace-a', 'Machine auth'))
    const machine = drizzle(machinePool, { schema })
    const paired = await redeemScopedBridgePairing(machine, created.id, created.code)
    expect(await resolveScopedBridgeCredential(machine, paired.token)).toEqual({ bridgeId: created.id, workspaceId: 'workspace-a', generation: 1 })
    expect(await machine.select().from(schema.workspaceBridges)).toHaveLength(0)
    await withScopedBridgeTransaction(machine, paired.token, async (tx, scope) => {
      expect((await tx.select().from(schema.workspaceBridges)).every(row => row.workspaceId === 'workspace-a')).toBe(true)
      await reportWorkspaceBridgeDevices(tx, scope, [{ serial: 'MACHINE-A', name: 'Android machine', state: 'device' }])
    })
    expect((await machinePool.query("select current_setting('app.workspace_id', true) as workspace")).rows[0].workspace).toBe('')
    await expect(machinePool.query('SELECT * FROM iam.sessions')).rejects.toThrow(/permission denied/)
    await expect(runtimePool.query('select * from public.workspace_bridge_verify($1,$2)', [created.id, '0'.repeat(64)])).rejects.toThrow(/permission denied/)
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => revokeWorkspaceBridge(tx, principal('a'), 'workspace-a', created.id))
    await expect(withScopedBridgeTransaction(machine, paired.token, async () => true)).rejects.toThrow(/Credential/)
  })

  it('handles real HTTP pairing, inventory, polling and completion using only the restricted machine role', async () => {
    const machine = drizzle(machinePool, { schema })
    const created = await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => createWorkspaceBridge(tx, principal('a'), 'workspace-a', 'HTTP office'))
    const request = (body: unknown, token?: string) => new Request('https://app.example.test/internal-bridge-test', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
    expect((await handleWorkspaceBridgeRequest(request({ action: 'poll' }), machine)).status).toBe(401)
    expect((await handleWorkspaceBridgeRequest(request({ action: 'exec', code: 'anything' }), machine)).status).toBe(400)
    const paired = await handleWorkspaceBridgeRequest(request({ action: 'pair', bridgeId: created.id, code: created.code }), machine)
    expect(paired.status).toBe(200)
    const credentials = await paired.json() as { token: string }
    expect((await handleWorkspaceBridgeRequest(request({ action: 'pair', bridgeId: created.id, code: created.code }), machine)).status).toBe(401)
    expect((await handleWorkspaceBridgeRequest(request({ action: 'heartbeat', devices: [{ serial: 'HTTP-DEVICE', name: 'Office Android', state: 'device' }] }, credentials.token), machine)).status).toBe(200)
    const [device] = await owner.select().from(schema.workspaceDevices).where(eq(schema.workspaceDevices.bridgeId, created.id))
    await owner.insert(schema.accounts).values({ id: 'http-device-account', workspaceId: 'workspace-a', username: 'http-account', platform: 'tiktok', automateTool: 'mobile-mcp' })
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => bindWorkspaceAccountDevice(tx, principal('a'), 'workspace-a', 'http-device-account', device.id))
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => queueWorkspaceDeviceCheck(tx, principal('a'), 'workspace-a', 'http-device-account'))
    const polled = await handleWorkspaceBridgeRequest(request({ action: 'poll' }, credentials.token), machine)
    expect(polled.status).toBe(200)
    const value = await polled.json() as { job: { jobId: string; claimToken: string; fence: number; serial: string; expectedUsername: string } }
    expect(value.job.serial).toBe('HTTP-DEVICE')
    expect(value.job.expectedUsername).toBe('http-account')
    expect(await (await handleWorkspaceBridgeRequest(request({ action: 'poll' }, credentials.token), machine)).json()).toEqual({ job: null })
    const checkpoint = { action: 'check', jobId: value.job.jobId, claimToken: value.job.claimToken, fence: value.job.fence, serial: value.job.serial }
    expect((await handleWorkspaceBridgeRequest(request(checkpoint, credentials.token), machine)).status).toBe(200)
    expect((await handleWorkspaceBridgeRequest(request({ ...checkpoint, serial: 'OTHER-DEVICE' }, credentials.token), machine)).status).toBe(409)
    const body = { action: 'complete', jobId: value.job.jobId, claimToken: value.job.claimToken, fence: value.job.fence, serial: value.job.serial, outcome: 'needs_action' }
    const completed = await handleWorkspaceBridgeRequest(request(body, credentials.token), machine)
    expect(completed.status).toBe(200)
    expect(await completed.json()).toEqual({ status: 'needs_action' })
    expect((await handleWorkspaceBridgeRequest(request({ action: 'heartbeat', workspaceId: 'workspace-b', devices: [] }, credentials.token), machine)).status).toBe(400)
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => revokeWorkspaceBridge(tx, principal('a'), 'workspace-a', created.id))
    expect((await handleWorkspaceBridgeRequest(request({ action: 'poll' }, credentials.token), machine)).status).toBe(401)
    expect((await machinePool.query("select current_setting('app.workspace_id',true) as workspace")).rows[0].workspace).toBe('')
  })

  it('permits only pairing and inventory on the restricted inventory transport', async () => {
    const machine = drizzle(inventoryPool, { schema })
    const created = await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => createWorkspaceBridge(tx, principal('a'), 'workspace-a', 'Inventory fixture'))
    const send = (body: unknown, token?: string) => handleWorkspaceBridgeRequest(new Request('https://example.test/inventory', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
    }), machine, 'inventory')
    for (const table of ['public.workspace_device_jobs', 'public.agent_access_tokens', 'iam.sessions', 'public.accounts']) {
      await expect(inventoryPool.query(`SELECT 1 FROM ${table}`)).rejects.toMatchObject({ code: '42501' })
    }
    await expect(inventoryPool.query('SELECT credential_hash FROM public.workspace_bridges')).rejects.toMatchObject({ code: '42501' })
    const pair = { action: 'pair', bridgeId: created.id, code: created.code }
    const paired = await send(pair)
    expect(paired.status).toBe(200)
    const { token } = await paired.json() as { token: string }
    expect((await send(pair)).status).toBe(401)
    for (const action of ['poll', 'claim', 'check', 'complete']) {
      const job = { jobId: 'fixture', claimToken: 'a'.repeat(43), fence: 1, serial: 'INVENTORY-FIXTURE' }
      const input = action === 'poll' ? {} : action === 'claim' ? { jobId: job.jobId } : action === 'complete' ? { ...job, outcome: 'needs_action' } : job
      expect((await send({ action, ...input }, token)).status).toBe(400)
    }
    const report = { action: 'heartbeat', devices: [{ serial: 'INVENTORY-FIXTURE', name: 'Fixture Android', state: 'device' }] }
    expect((await send(report, token)).status).toBe(200)
    expect((await send(report, token)).status).toBe(200)
    const devices = await owner.select().from(schema.workspaceDevices).where(eq(schema.workspaceDevices.bridgeId, created.id))
    expect(devices).toHaveLength(1)
    expect(devices[0].name).toBe('Fixture Android')
    await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => revokeWorkspaceBridge(tx, principal('a'), 'workspace-a', created.id))
    expect((await send(report, token)).status).toBe(401)
  })

  it('restricts the internal inventory deployment to one exact workspace and rolls back other-workspace pairing', async () => {
    const createdA = await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', tx => createWorkspaceBridge(tx, principal('a'), 'workspace-a', 'Internal A'))
    const createdB = { id: 'b'.repeat(21), code: `wpair_${'d'.repeat(32)}` }
    await owner.insert(schema.workspaceBridges).values({ id: createdB.id, workspaceId: 'workspace-b', name: 'Other B', hostId: 'internal-other-host', pairingHash: createHash('sha256').update(createdB.code).digest('hex'), pairingExpiresAt: new Date(Date.now() + 600_000).toISOString() })
    const machine = drizzle(internalInventoryPool, { schema })
    vi.stubEnv('INTERNAL_INVENTORY_ENABLED', 'true')
    vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', 'workspace-a')
    vi.stubEnv('AUTH_PROVIDER', 'supabase')
    vi.stubEnv('AUTH_ORGANIZATION_ID', 'org-a')
    vi.stubEnv('AUTH_APPLICATION_ID', 'test-app')
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test')
    try {
      await validateInternalInventoryBinding(machine, getInternalInventoryBinding())
      await expect(internalInventoryPool.query('SELECT * FROM agent_access_tokens')).rejects.toThrow(/permission denied/)
      await expect(internalInventoryPool.query('SELECT * FROM iam.sessions')).rejects.toThrow(/permission denied/)
      expect(await withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', async () => true)).toBe(true)
      await expect(withWorkspaceTransaction(runtime, principal('b'), 'workspace-b', async () => true)).rejects.toThrow(/ditolak/)
      const send = (body: unknown) => handleWorkspaceBridgeRequest(new Request('https://example.test/api/internal-inventory/bridge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), machine, 'inventory')
      expect((await send({ action: 'pair', bridgeId: createdB.id, code: createdB.code })).status).toBe(401)
      const [untouched] = await owner.select().from(schema.workspaceBridges).where(eq(schema.workspaceBridges.id, createdB.id))
      expect(untouched.credentialHash).toBeNull()
      expect(untouched.pairingHash).not.toBeNull()
      expect((await send({ action: 'pair', bridgeId: createdA.id, code: createdA.code })).status).toBe(200)
      vi.stubEnv('AUTH_ORGANIZATION_ID', 'wrong-org')
      await expect(withWorkspaceTransaction(runtime, principal('a'), 'workspace-a', async () => true)).rejects.toThrow(/ditolak/)
    } finally { vi.unstubAllEnvs() }
  })

  it('runs native control DCR, direct command round-trip, and refresh rotation continuity on three dedicated restricted logins', async () => {
    // Release earlier single-test role pools before opening the three dedicated native-control pools
    // so the disposable cluster's max_connections=16 limit is never exceeded under fast sequential runs.
    await Promise.all([parallelPool, inheritedPool, machinePool, maintenancePool, agentPool, agentParallelPool, inventoryPool, nativeMachinePool, nativeAuthorityPool, internalInventoryPool].map(closePool))
    const now = Date.now(), origin = 'https://example.test', workspaceId = 'workspace-a'
    vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-scoped-oauth-postgres')
    const user = drizzle(nativeControlUserPool, { schema }), machine = drizzle(nativeControlMachinePool, { schema }), authority = drizzle(nativeControlAuthorityPool, { schema })
    // Role separation is enforced by PostgreSQL, not by an object inequality check.
    for (const denied of [
      'SELECT * FROM native_operation_consents', 'SELECT * FROM native_resource_ownerships',
      'UPDATE native_resource_ownerships SET revoked_at = revoked_at', 'SELECT * FROM accounts',
    ]) await expect(nativeControlMachinePool.query(denied)).rejects.toMatchObject({ code: '42501' })
    for (const denied of [
      'SELECT * FROM iam.sessions', 'SELECT * FROM accounts', 'UPDATE native_resource_ownerships SET revoked_at = revoked_at',
      `SELECT public.agent_credential_context('access', '${'a'.repeat(64)}')`, 'SELECT * FROM native_mobile_jobs',
    ]) await expect(nativeControlAuthorityPool.query(denied)).rejects.toMatchObject({ code: '42501' })
    await expect(nativeControlUserPool.query('SELECT tokens_encrypted FROM iam.sessions')).rejects.toMatchObject({ code: '42501' })
    await expect(nativeControlUserPool.query('SELECT * FROM workspace_mobile_commands')).rejects.toMatchObject({ code: '42501' })
    try {
      await owner.update(schema.teamMembers).set({ accountLevel: 'admin', canManageDeviceConnections: true, pagePermissions: { '/accounts': 'manage' } }).where(eq(schema.teamMembers.id, 'staff-a'))
      const nativeBridgeId = 'native-control-bridge'
      await owner.insert(schema.workspaceBridges).values({ id: nativeBridgeId, workspaceId, hostId: 'native-control-host', name: 'Native fixture', credentialHash: 'f'.repeat(64) })
      await owner.insert(schema.workspaceDevices).values({ id: 'native-control-device', workspaceId, bridgeId: nativeBridgeId, serial: 'PRIVATE-SERIAL', name: 'Native fixture', state: 'device', lastSeenAt: new Date(now).toISOString() })

      // 1. RFC 7591 DCR using the restricted affiliate_native_control_user_staging role (column-scoped INSERT only).
      const dcrResponse = await handleNativeControlDcr(
        new Request(`${origin}/api/agent-mcp/native/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_name: 'Disposable PG DCR Client',
            redirect_uris: ['http://localhost:54321/callback'],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          }),
        }),
        user,
        workspaceId,
        { now },
      )
      expect(dcrResponse.status).toBe(201)
      const dcr = await dcrResponse.json() as { client_id: string }
      expect(dcr.client_id).toMatch(/^dcr_/)
      // Restricted role cannot UPDATE or DELETE the DCR client row.
      await expect(nativeControlUserPool.query(`UPDATE agent_clients SET active = false WHERE id = '${dcr.client_id}'`)).rejects.toMatchObject({ code: '42501' })
      await expect(nativeControlUserPool.query(`DELETE FROM agent_clients WHERE id = '${dcr.client_id}'`)).rejects.toMatchObject({ code: '42501' })

      // 2. Consent approval with port-agnostic localhost redirect + 24h TTL + token issuance.
      const verifier = 'native-control-verifier-'.repeat(3)
      const authorization = {
        response_type: 'code',
        client_id: dcr.client_id,
        redirect_uri: 'http://localhost:61111/callback',
        resource: `${origin}/api/agent-mcp/native`,
        scope: AGENT_CONTROL_SCOPE,
        state: 'native-control-state',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }
      const consent = await withWorkspaceTransaction(user, principal('a'), workspaceId, tx => beginAgentConsent(tx, principal('a'), workspaceId, origin, authorization, now, AGENT_CONTROL_SCOPE))
      const fullDayExpiry = new Date(now + AGENT_CONTROL_TTL_MS).toISOString()
      const decided = await withWorkspaceTransaction(user, principal('a'), workspaceId, tx => decideAgentConsent(tx, principal('a'), workspaceId, origin, { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['native-control-device'], expiresAt: fullDayExpiry }, now, AGENT_CONTROL_SCOPE))
      if (decided.decision !== 'approved') throw new Error('Expected control approval')
      const tokens = await withWorkspaceTransaction(user, principal('a'), workspaceId, tx => createAgentTokenFamily(tx, principal('a'), workspaceId, decided.delegationId, origin, now, AGENT_CONTROL_SCOPE))
      expect(tokens.scope).toBe(AGENT_CONTROL_SCOPE)
      const [grant] = await owner.select().from(schema.agentDelegations).where(eq(schema.agentDelegations.id, decided.delegationId))
      expect(grant).toMatchObject({ scope: AGENT_CONTROL_SCOPE, resource: `${origin}/api/agent-mcp/native`, expiresAt: fullDayExpiry })

      // 3. Direct command round-trip across user -> machine + authority (no per-tap consent table writes).
      const binding = { platform: 'win32' as const, cwd: 'C:\\native-private' }
      const credential = `wbridge_${nativeBridgeId}_${'q'.repeat(43)}`
      await owner.update(schema.workspaceBridges).set({ credentialHash: createHash('sha256').update(credential).digest('hex') }).where(eq(schema.workspaceBridges.id, nativeBridgeId))
      const tools: Tool[] = [
        { name: 'mobile_type_keys', inputSchema: { type: 'object', properties: { device: { type: 'string' }, text: { type: 'string' } } } },
        { name: 'mobile_save_screenshot', inputSchema: { type: 'object', properties: { device: { type: 'string' }, saveTo: { type: 'string' } } } },
      ]
      const connector = createNativeConnectorClient({
        endpoint: `${origin}/api/internal-native`,
        credential,
        binding: { workspaceId, bridgeId: nativeBridgeId, generation: 1 },
        fetch: (url, init) => handleAuthorizedNativeConnector(new Request(url, init), { machineDb: machine, authorityDb: authority, origin, binding }),
      })
      const signal = new AbortController().signal
      const session = await connector.registerCatalog(tools, signal)
      const selected = await withWorkspaceTransaction(user, principal('a'), workspaceId, tx => selectNativeConnector(user, principal('a'), workspaceId, decided.delegationId, origin, { now, transaction: run => run(tx) }))
      expect(selected).toEqual(session)

      const clientSessions = createNativeClientSessionStore(user, origin)
      const issuedSession = await clientSessions.issue(tokens.accessToken, session, now)
      const capabilities = nativeControlCapabilities(binding)
      const operations = await createNativeUserOperations({ db: user, token: tokens.accessToken, origin, session, capabilities, clientSessionId: issuedSession.clientSessionId })
      await operations.enqueue('native-direct-op-1', { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'direct roundtrip' } })
      const claim1 = (await connector.poll(session, signal))!
      expect(claim1.command).toEqual({ name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'direct roundtrip' } })
      await connector.checkpoint(nativeClaimProof(claim1), signal)
      const result1 = { content: [{ type: 'text' as const, text: 'synthetic direct result' }], structuredContent: { preserved: true } }
      await connector.complete(nativeClaimProof(claim1), result1, signal)
      expect(await operations.readResult('native-direct-op-1')).toMatchObject({ status: 'completed', result: result1 })

      // 4. Refresh token rotation mid-session: same mcp-session-id stays valid and runs next tool seamlessly!
      const rotated = await exchangeAgentCredential(user, origin, { kind: 'refresh', token: tokens.refreshToken, clientId: dcr.client_id, resource: `${origin}/api/agent-mcp/native` }, now + 1000, AGENT_CONTROL_SCOPE)
      expect(rotated.accessToken).not.toBe(tokens.accessToken)
      const resolvedAfterRotate = await clientSessions.resolve(rotated.accessToken, issuedSession.handle, now + 1000)
      expect(resolvedAfterRotate).toMatchObject({ clientSessionId: issuedSession.clientSessionId, connectorSession: session })

      const rotatedOps = await createNativeUserOperations({ db: user, token: rotated.accessToken, origin, session, capabilities, clientSessionId: issuedSession.clientSessionId })
      await rotatedOps.enqueue('native-direct-op-2', { name: 'mobile_save_screenshot', arguments: { device: 'PRIVATE-SERIAL', saveTo: 'snap.png' } })
      const claim2 = (await connector.poll(session, signal))!
      await connector.checkpoint(nativeClaimProof(claim2), signal)
      // Even if the in-flight access token is revoked after checkpoint, complete still succeeds so the action isn't wedged.
      const rotatedHash = createHash('sha256').update(rotated.accessToken).digest('hex')
      await owner.update(schema.agentAccessTokens).set({ revokedAt: new Date(now + 2000).toISOString() }).where(eq(schema.agentAccessTokens.tokenHash, rotatedHash))
      const result2 = { content: [{ type: 'text' as const, text: 'saved snap.png' }] }
      await connector.complete(nativeClaimProof(claim2), result2, signal)
      await owner.update(schema.agentAccessTokens).set({ revokedAt: null }).where(eq(schema.agentAccessTokens.tokenHash, rotatedHash))
      expect(await rotatedOps.readResult('native-direct-op-2')).toMatchObject({ status: 'completed', result: result2 })

      // Authority pool remains strictly SELECT-only.
      await expect(nativeControlAuthorityPool.query('UPDATE native_operation_consents SET revoked_at = revoked_at')).rejects.toMatchObject({ code: '42501' })
      await expect(nativeControlAuthorityPool.query("INSERT INTO agent_clients (workspace_id, id, name, redirect_uris) VALUES ('workspace-a', 'bad', 'bad', '[\"http://127.0.0.1/cb\"]')")).rejects.toMatchObject({ code: '42501' })
    } finally {
      await ownerPool.query("DELETE FROM workspace_settings WHERE workspace_id = 'workspace-a' AND key LIKE 'agent-rate:%'")
      vi.unstubAllEnvs()
    }
  })

  it('does not grant runtime access to raw sessions or legacy business data', async () => {
    await expect(runtimePool.query('SELECT tokens_encrypted FROM iam.sessions')).rejects.toThrow(/permission denied/)
    await expect(runtimePool.query('SELECT * FROM accounts')).rejects.toThrow(/permission denied/)
  })
})
