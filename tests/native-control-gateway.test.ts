import { afterEach, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js'
import { eq, sql } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { encryptSecret } from '@/lib/crypto'
import { createTestDb } from './helpers/test-db'

const mocked = vi.hoisted(() => ({
  cookies: vi.fn(),
  resolveProviderSession: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: mocked.cookies }))
vi.mock('@/lib/auth/runtime', () => ({ resolveProviderSession: mocked.resolveProviderSession }))

// PGlite's single login is the table owner, so the runtime-role guard in the real
// withWorkspaceTransaction cannot pass here. This swap keeps the whole gateway composition real
// (RLS workspace context, grant/session/consent checks) while the restricted-role guarantee is
// covered by tests/workspace-postgres.integration.ts on disposable PostgreSQL.
vi.mock('@/lib/workspaces/transaction', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/workspaces/transaction')>()
  const { resolveWorkspaceContext } = await import('@/lib/workspaces/context')
  const { sql } = await import('drizzle-orm')
  return {
    ...actual,
    withWorkspaceTransaction: async <T>(db: DbConnection, principal: Parameters<typeof resolveWorkspaceContext>[1], workspaceId: string, run: (tx: DbConnection) => Promise<T>) =>
      db.transaction(async transaction => {
        const tx = transaction as DbConnection
        const context = await resolveWorkspaceContext(tx, principal, workspaceId)
        if (!context) throw new Error('Akses workspace ditolak')
        await tx.execute(sql`select set_config('app.workspace_id', ${context.workspaceId}, true)`)
        return run(tx)
      }),
  }
})
import {
  iamOrganizations, iamApplications, iamIdentities, iamMemberships, iamGrants, iamPrincipalMappings,
  teamMembers, workspaces, workspaceMembers, workspaceBridges, workspaceDevices,
  agentClients, agentDelegationDevices, agentDelegations, nativeMobileSessions,
} from '@/db/schema'
import { beginAgentConsent, decideAgentConsent } from '@/lib/agent-auth/consent'
import { AGENT_CONTROL_SCOPE, AGENT_READ_SCOPE, agentControlResource, agentResource, parseAgentAuthorization } from '@/lib/agent-auth/contract'
import { createAgentTokenFamily } from '@/lib/agent-auth/refresh-tokens'
import { exchangeAgentCredential } from '@/lib/agent-auth/runtime'
import { createNativeDbOperations } from '@/lib/workspaces/native-mobile-db'
import { includeNewPhones } from '@/lib/agent-all-phones'
import { mutateInternalInventoryPrefs } from '@/lib/internal-inventory-prefs'
import { handleNativeControlGateway } from '@/lib/agent-mcp/native-control-gateway'
import { handleNativeControlBrowserRequest } from '@/lib/agent-mcp/native-control-browser'
import { handleNativeControlDcr } from '@/lib/agent-mcp/native-control-dcr'
import { selectNativeConnector } from '@/lib/agent-mcp/native-control-connector'
import { delegatedSessionOwnership, nativeControlCapabilities } from '@/lib/agent-mcp/native-control-consent'
import { nativeCatalogDigest, nativeClaimProof, type NativeMobileSession } from '@/connector/protocol/native-mobile-session'
import type { DbConnection } from '@/db'
import type { NativeControlBinding } from '@/lib/agent-mcp/native-control-policy'

afterEach(() => {
  vi.unstubAllEnvs()
  mocked.cookies.mockReset()
  mocked.resolveProviderSession.mockReset()
})

const origin = 'https://example.test'
const workspaceId = 'native-workspace'
const binding: NativeControlBinding = { workspaceId, organizationId: 'native-org', applicationId: 'native-app', origin, platform: 'win32', cwd: 'C:\\native-private' }
const tools = [{ name: 'mobile_type_keys', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' }, text: { type: 'string' } }, required: ['device', 'text'] } }]
const verifier = 'native-verifier-'.repeat(4)

async function fixture() {
  vi.stubEnv('CREDENTIALS_SECRET', 'disposable-native-control-consent')
  const db = await createTestDb()
  const principal = { identityId: 'native-human', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000001', staffId: 'native-staff', applicationId: 'native-app', realm: 'staff' as const }
  await db.insert(iamOrganizations).values({ id: 'native-org', name: 'Native' })
  await db.insert(iamApplications).values({ id: principal.applicationId, name: 'Native' })
  await db.insert(iamIdentities).values({ id: principal.identityId, issuer: principal.issuer, subject: principal.subject, realm: 'staff', username: 'native-staff', email: 'native@example.test', state: 'provisioned' })
  await db.insert(teamMembers).values({ id: principal.staffId, name: 'Native', type: 'human', status: 'active', accountLevel: 'admin', canManageDeviceConnections: true, pagePermissions: { '/accounts': 'manage' } })
  await db.insert(iamMemberships).values({ organizationId: 'native-org', identityId: principal.identityId })
  await db.insert(iamGrants).values({ organizationId: 'native-org', applicationId: principal.applicationId, identityId: principal.identityId })
  await db.insert(iamPrincipalMappings).values({ id: 'native-mapping', organizationId: 'native-org', applicationId: principal.applicationId, identityId: principal.identityId, realm: 'staff', staffId: principal.staffId })
  await db.insert(workspaces).values({ id: workspaceId, organizationId: 'native-org', applicationId: principal.applicationId, name: 'Native' })
  await db.insert(workspaceMembers).values({ workspaceId, organizationId: 'native-org', applicationId: principal.applicationId, identityId: principal.identityId, mappingId: 'native-mapping' })
  await db.insert(workspaceBridges).values({ id: 'native-bridge', workspaceId, hostId: 'native-host', name: 'Native host', credentialHash: 'a'.repeat(64) })
  await db.insert(workspaceDevices).values([
    { id: 'native-device', workspaceId, bridgeId: 'native-bridge', serial: 'PRIVATE-SERIAL', name: 'Selected', state: 'device', lastSeenAt: new Date().toISOString() },
    { id: 'native-other-device', workspaceId, bridgeId: 'native-bridge', serial: 'OTHER-SERIAL', name: 'Not selected', state: 'device', lastSeenAt: new Date().toISOString() },
  ])
  await db.insert(agentClients).values({ workspaceId, id: 'native-client', name: 'Native client', redirectUris: ['http://127.0.0.1/callback'] })
  const now = Date.now()
  const authorization = { response_type: 'code' as const, client_id: 'native-client', redirect_uri: 'http://127.0.0.1:54321/callback', resource: agentControlResource(origin), scope: AGENT_CONTROL_SCOPE, state: 'native-state', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' as const }
  const scoped = <T>(run: (tx: DbConnection) => Promise<T>) => db.transaction(async tx => {
    await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
    return run(tx as DbConnection)
  })
  return { db, principal, now, authorization, scoped }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

async function controlGrant(f: Fixture, deviceIds: string[] = ['native-device'], now = f.now) {
  const consent = await f.scoped(tx => beginAgentConsent(tx, f.principal, workspaceId, origin, f.authorization, now, AGENT_CONTROL_SCOPE))
  const decided = await f.scoped(tx => decideAgentConsent(tx, f.principal, workspaceId, origin, { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds }, now, AGENT_CONTROL_SCOPE))
  if (decided.decision !== 'approved') throw new Error('Expected approval')
  const [grant] = await f.db.select().from(agentDelegations).where(eq(agentDelegations.id, decided.delegationId))
  const tokens = await f.scoped(tx => createAgentTokenFamily(tx, f.principal, workspaceId, grant.id, origin, now, AGENT_CONTROL_SCOPE))
  return { grant, tokens }
}

async function connectorSession(f: Fixture, id = 'native-connector', bridgeId = 'native-bridge'): Promise<NativeMobileSession> {
  const session: NativeMobileSession = { workspaceId, bridgeId, generation: 1, sessionId: id, catalogDigest: nativeCatalogDigest(tools), expiresAt: new Date(f.now + 24 * 60 * 60_000).toISOString() }
  await f.db.insert(nativeMobileSessions).values({ id, workspaceId, bridgeId, generation: 1, catalogDigest: session.catalogDigest, catalogEncrypted: encryptSecret(JSON.stringify(tools)), expiresAt: session.expiresAt })
  return session
}

it('keeps read and control scopes separate and never widens a stored read grant', async () => {
  const f = await fixture()
  await expect(f.scoped(tx => beginAgentConsent(tx, f.principal, workspaceId, origin, f.authorization, f.now))).rejects.toThrow(/scope/)
  const readAuthorization = { ...f.authorization, resource: agentResource(origin), scope: AGENT_READ_SCOPE }
  expect(() => parseAgentAuthorization(readAuthorization, origin, AGENT_CONTROL_SCOPE)).toThrow(/scope/)
  expect(parseAgentAuthorization(readAuthorization, origin).scope).toBe(AGENT_READ_SCOPE)
  expect(() => parseAgentAuthorization({ ...f.authorization, scope: AGENT_READ_SCOPE }, origin)).toThrow(/resource/)
  const consent = await f.scoped(tx => beginAgentConsent(tx, f.principal, workspaceId, origin, readAuthorization, f.now))
  const read = await f.scoped(tx => decideAgentConsent(tx, f.principal, workspaceId, origin, { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['native-device'] }, f.now))
  if (read.decision !== 'approved') throw new Error('Expected approval')
  const [readGrant] = await f.db.select().from(agentDelegations).where(eq(agentDelegations.id, read.delegationId))
  expect(readGrant.scope).toBe(AGENT_READ_SCOPE)
  expect(readGrant.resource).toBe(agentResource(origin))
  const readTokens = await f.scoped(tx => createAgentTokenFamily(tx, f.principal, workspaceId, readGrant.id, origin, f.now))
  expect(readTokens.scope).toBe(AGENT_READ_SCOPE)
  await expect(f.scoped(tx => createAgentTokenFamily(tx, f.principal, workspaceId, readGrant.id, origin, f.now, AGENT_CONTROL_SCOPE))).rejects.toThrow()
  await expect(exchangeAgentCredential(f.db, origin, { kind: 'refresh', token: readTokens.refreshToken, clientId: 'native-client', resource: agentResource(origin) }, f.now + 1, AGENT_CONTROL_SCOPE)).rejects.toThrow()
  const { grant } = await controlGrant(f)
  expect(grant.scope).toBe(AGENT_CONTROL_SCOPE)
  expect(grant.resource).toBe(agentControlResource(origin))
  await expect(exchangeAgentCredential(f.db, origin, { kind: 'refresh', token: (await controlGrant(f)).tokens.refreshToken, clientId: 'native-client', resource: agentResource(origin) }, f.now + 1, AGENT_CONTROL_SCOPE)).rejects.toThrow()
  // An Admin with /accounts:manage but without the explicit device-connection grant must be rejected for devices:control.
  await f.db.update(teamMembers).set({ canManageDeviceConnections: false }).where(eq(teamMembers.id, f.principal.staffId))
  const ungranted = await f.scoped(tx => beginAgentConsent(tx, f.principal, workspaceId, origin, f.authorization, f.now, AGENT_CONTROL_SCOPE))
  await expect(f.scoped(tx => decideAgentConsent(tx, f.principal, workspaceId, origin, { id: ungranted.id, confirmation: ungranted.confirmation, decision: 'approved', deviceIds: ['native-device'] }, f.now, AGENT_CONTROL_SCOPE))).rejects.toThrow()
  await f.db.update(teamMembers).set({ accountLevel: 'user', pagePermissions: { '/accounts': 'view' } }).where(eq(teamMembers.id, f.principal.staffId))
  const denied = await f.scoped(tx => beginAgentConsent(tx, f.principal, workspaceId, origin, f.authorization, f.now, AGENT_CONTROL_SCOPE))
  await expect(f.scoped(tx => decideAgentConsent(tx, f.principal, workspaceId, origin, { id: denied.id, confirmation: denied.confirmation, decision: 'approved', deviceIds: ['native-device'] }, f.now, AGENT_CONTROL_SCOPE))).rejects.toThrow()
})

it('selects exactly one delegated connector and rejects missing, ambiguous and other-bridge sessions', async () => {
  const f = await fixture()
  const { grant } = await controlGrant(f)
  await expect(f.scoped(tx => selectNativeConnector(tx, f.principal, workspaceId, grant.id, origin, { now: f.now, transaction: run => run(tx) }))).rejects.toThrow(/No delegated native connector/)
  const session = await connectorSession(f)
  expect(await f.scoped(tx => selectNativeConnector(tx, f.principal, workspaceId, grant.id, origin, { now: f.now, transaction: run => run(tx) }))).toEqual(session)
  await connectorSession(f, 'native-connector-2')
  await expect(f.scoped(tx => selectNativeConnector(tx, f.principal, workspaceId, grant.id, origin, { now: f.now, transaction: run => run(tx) }))).rejects.toThrow(/Ambiguous/)
  await f.db.update(nativeMobileSessions).set({ revokedAt: new Date(f.now).toISOString() }).where(eq(nativeMobileSessions.id, 'native-connector-2'))
  await f.db.insert(workspaceBridges).values({ id: 'other-bridge', workspaceId, hostId: 'other-host', name: 'Other', credentialHash: 'b'.repeat(64) })
  await f.db.insert(workspaceDevices).values({ id: 'other-device', workspaceId, bridgeId: 'other-bridge', serial: 'OTHER-BRIDGE', name: 'Other', state: 'device', lastSeenAt: new Date(f.now).toISOString() })
  // One grant may span two PCs: the chat drives the PC with a phone online.
  const both = await controlGrant(f, ['native-device', 'native-other-device', 'other-device'])
  expect(await f.scoped(tx => selectNativeConnector(tx, f.principal, workspaceId, both.grant.id, origin, { now: f.now, transaction: run => run(tx) }))).toEqual(session)
  const other = await controlGrant(f, ['other-device'])
  await expect(f.scoped(tx => selectNativeConnector(tx, f.principal, workspaceId, other.grant.id, origin, { now: f.now, transaction: run => run(tx) }))).rejects.toThrow(/No delegated|Ambiguous/)
})

it('supports multi-device devices:control grants and stays active when a subset of delegated phones is online', async () => {
  vi.stubEnv('CREDENTIALS_SECRET', 'disposable-multi-device-control')
  const f = await fixture()
  await f.db.insert(workspaceDevices).values({
    id: 'native-device-2',
    workspaceId,
    bridgeId: 'native-bridge',
    serial: 'GALAXY-A30-SERIAL',
    name: 'Galaxy A30',
    state: 'device',
    lastSeenAt: new Date(f.now).toISOString(),
  })
  const { grant, tokens } = await controlGrant(f, ['native-device', 'native-device-2'])
  const session = await connectorSession(f)
  expect(await f.scoped(tx => selectNativeConnector(tx, f.principal, workspaceId, grant.id, origin, { now: f.now, transaction: run => run(tx) }))).toEqual(session)

  const runtime = { binding, user: f.db, machine: f.db, authority: f.db }
  const initBody = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'test', version: '1' } } }
  const initBoth = await handleNativeControlGateway(
    new Request(`${origin}/api/agent-mcp/native`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokens.accessToken}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(initBody),
    }),
    runtime,
  )
  expect(initBoth.status).toBe(200)
  const bothText = await initBoth.text()
  expect(bothText).toContain('PRIVATE-SERIAL')
  expect(bothText).toContain('GALAXY-A30-SERIAL')

  // Unplugging the first phone keeps the second online phone working seamlessly.
  await f.db.update(workspaceDevices).set({ state: 'offline' }).where(eq(workspaceDevices.id, 'native-device'))
  const initOneOnline = await handleNativeControlGateway(
    new Request(`${origin}/api/agent-mcp/native`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokens.accessToken}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ ...initBody, id: 2 }),
    }),
    runtime,
  )
  expect(initOneOnline.status).toBe(200)
  const oneOnlineText = await initOneOnline.text()
  expect(oneOnlineText).toContain('GALAXY-A30-SERIAL')
  expect(oneOnlineText).not.toContain('PRIVATE-SERIAL')
})

it('authorizes delegated session capabilities directly and rejects other-device, traversal and extension calls', async () => {
  const f = await fixture()
  const session = await connectorSession(f)
  const capabilities = nativeControlCapabilities(binding)
  const devices = [{ id: 'native-device', serial: 'PRIVATE-SERIAL', bridgeId: session.bridgeId }]
  const ownership = delegatedSessionOwnership({ session, serials: ['PRIVATE-SERIAL'], platform: binding.platform, cwd: binding.cwd })
  expect(ownership.hostInventory).toBe(true)
  expect(ownership.allowWorkspaceFiles).toBe(true)
  expect(ownership.recordingDevices).toEqual(['PRIVATE-SERIAL'])

  // Allowed: delegated device action, host inventory, recording on delegated device, cloud, sandboxed workspace file.
  for (const command of [
    { name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'ok' } },
    { name: 'mobile_list_available_devices', arguments: {} },
    { name: 'mobile_start_screen_recording', arguments: { device: 'PRIVATE-SERIAL' } },
    { name: 'mobile_save_screenshot', arguments: { device: 'PRIVATE-SERIAL', saveTo: 'snap.png' } },
    { name: 'mobile_login_to_cloud_provider', arguments: {} },
  ]) {
    await expect(f.scoped(tx => capabilities(tx, { admission: { operationId: 'op', session, command, authority: {} }, devices, principal: f.principal }, f.now))).resolves.toBeUndefined()
  }

  // Denied: non-delegated device, path traversal outside workspace, unknown extension tool.
  for (const command of [
    { name: 'mobile_type_keys', arguments: { device: 'OTHER-SERIAL', text: 'no' } },
    { name: 'mobile_save_screenshot', arguments: { device: 'PRIVATE-SERIAL', saveTo: '..\\escape.png' } },
    { name: 'mobile_unknown_extension', arguments: { device: 'PRIVATE-SERIAL' } },
  ]) {
    await expect(f.scoped(tx => capabilities(tx, { admission: { operationId: 'op', session, command, authority: {} }, devices, principal: f.principal }, f.now))).rejects.toThrow()
  }
})

it('supports RFC 7591 dynamic client registration for public PKCE clients', async () => {
  const f = await fixture()
  const register = (body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }, method = 'POST') =>
    handleNativeControlDcr(
      new Request(`${origin}/api/agent-mcp/native/register`, { method, headers, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }),
      f.db,
      workspaceId,
      { now: f.now, transaction: f.scoped },
    )

  const created = await register({
    client_name: 'Claude Code',
    redirect_uris: ['http://localhost:54321/callback', 'http://127.0.0.1:55555/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    software_id: 'claude-code-cli', // Unknown RFC 7591 metadata must be ignored, not rejected.
  })
  expect(created.status).toBe(201)
  const payload = await created.json() as { client_id: string; client_name: string; redirect_uris: string[]; token_endpoint_auth_method: string }
  expect(payload.client_id).toMatch(/^dcr_/)
  expect(payload.client_name).toBe('Claude Code')
  expect(payload.redirect_uris).toEqual(['http://localhost:54321/callback', 'http://127.0.0.1:55555/callback'])
  expect(payload.token_endpoint_auth_method).toBe('none')

  const [stored] = await f.db.select().from(agentClients).where(eq(agentClients.id, payload.client_id))
  expect(stored).toMatchObject({ workspaceId, name: 'Claude Code', active: true })

  expect((await register({ redirect_uris: ['http://evil.test/cb'] })).status).toBe(400)
  expect((await register({ redirect_uris: ['http://localhost:54321/cb'] }, { 'Content-Type': 'text/plain' })).status).toBe(415)
  expect((await register({}, {}, 'GET')).status).toBe(405)
})

it('resolves workspaceId === "current" alias on native browser endpoint and includes mcpUrl', async () => {
  const f = await fixture()
  const sessionCookie = `sb1_${'s'.repeat(43)}`
  mocked.cookies.mockResolvedValue({
    get: (name: string) => name === 'dash_session' ? { value: sessionCookie } : undefined,
  })
  mocked.resolveProviderSession.mockResolvedValue({
    identityId: f.principal.identityId,
    subject: f.principal.subject,
    envelope: { issuer: f.principal.issuer, organizationId: 'native-org', applicationId: 'native-app' },
    mapping: { id: 'native-mapping', organizationId: 'native-org', applicationId: 'native-app', realm: 'staff', staffId: f.principal.staffId },
  })
  const runtime = { binding, user: f.db, machine: f.db, authority: f.db }
  const res = await handleNativeControlBrowserRequest(new Request(`${origin}/api/agent-mcp/native/auth/current`), runtime, f.db, 'current')
  expect(res.status).toBe(200)
  const json = await res.json() as { workspaceName: string; mcpUrl: string }
  expect(json.workspaceName).toBe('Native')
  expect(json.mcpUrl).toBe(`${origin}/api/agent-mcp/native`)

  const wrongWs = await handleNativeControlBrowserRequest(new Request(`${origin}/api/agent-mcp/native/auth/other-workspace`), runtime, f.db, 'other-workspace')
  expect(wrongWs.status).toBe(403)

  // Ungranted Admin without canManageDeviceConnections receives 403 on the native browser endpoint.
  await f.db.update(teamMembers).set({ canManageDeviceConnections: false }).where(eq(teamMembers.id, f.principal.staffId))
  const ungrantedBrowser = await handleNativeControlBrowserRequest(new Request(`${origin}/api/agent-mcp/native/auth/current`), runtime, f.db, 'current')
  expect(ungrantedBrowser.status).toBe(403)
})

it('gives website data with the owner approval, and lets only the owner change it', async () => {
  const f = await fixture()
  const sessionCookie = `sb1_${'s'.repeat(43)}`
  mocked.cookies.mockResolvedValue({ get: (name: string) => name === 'dash_session' ? { value: sessionCookie } : undefined })
  mocked.resolveProviderSession.mockResolvedValue({
    identityId: f.principal.identityId,
    subject: f.principal.subject,
    envelope: { issuer: f.principal.issuer, organizationId: 'native-org', applicationId: 'native-app' },
    mapping: { id: 'native-mapping', organizationId: 'native-org', applicationId: 'native-app', realm: 'staff', staffId: f.principal.staffId },
  })
  const runtime = { binding, user: f.db, machine: f.db, authority: f.db }
  const url = `${origin}/api/agent-mcp/native/auth/current`
  const send = async (body?: unknown, from = origin) => {
    const request = body === undefined ? new Request(url) : new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', origin: from, host: 'example.test' }, body: JSON.stringify(body) })
    const response = await handleNativeControlBrowserRequest(request, runtime, f.db, 'current')
    return { status: response.status, json: await response.json() as Record<string, unknown> }
  }
  const approve = async (extra: Record<string, unknown> = {}) => {
    const { json: consent } = await send({ action: 'begin', authorization: f.authorization })
    const { status, json } = await send({ action: 'decide', consentId: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['native-device'], ...extra })
    expect(status).toBe(200)
    return json.delegationId as string
  }
  const access = async () => {
    const { json } = await send()
    return { may: json.mayGiveWebsiteData, ids: (json.grants as { id: string; websiteData: boolean }[]).filter(grant => grant.websiteData).map(grant => grant.id) }
  }

  // Someone who only manages the phones gives the phone, nothing more.
  const byStaff = await approve()
  expect(await access()).toEqual({ may: false, ids: [] })
  expect((await send({ action: 'website_access', delegationId: byStaff, allowed: true })).status).toBe(403)

  await f.db.update(teamMembers).set({ role: 'admin' }).where(eq(teamMembers.id, f.principal.staffId))
  await f.db.update(iamMemberships).set({ role: 'owner' }).where(eq(iamMemberships.identityId, f.principal.identityId))
  const byOwner = await approve()
  expect(await access()).toEqual({ may: true, ids: [byOwner] })

  expect((await send({ action: 'website_access', delegationId: byStaff, allowed: true })).status).toBe(200)
  expect((await send({ action: 'website_access', delegationId: byOwner, allowed: false }, 'https://evil.test')).status).toBe(403)
  expect((await send({ action: 'website_access', delegationId: byOwner, allowed: false })).status).toBe(200)
  expect((await access()).ids).toEqual([byStaff])

  // Approved for every phone: later ones join by themselves, ticked grants stay as they were.
  const forAll = await approve({ allPhones: true })
  const later = { workspaceId, bridgeId: 'native-bridge', state: 'device', lastSeenAt: new Date().toISOString() }
  await f.db.insert(workspaceDevices).values([
    { ...later, id: 'hp-baru', serial: 'BARU', name: 'HP Baru' },
    { ...later, id: 'hp-diputuskan', serial: 'DIPUTUSKAN', name: 'HP Diputuskan' },
  ])
  await mutateInternalInventoryPrefs(f.db, { action: 'hide_device', deviceId: 'hp-diputuskan', hidden: true })
  await includeNewPhones(f.db, workspaceId)
  await includeNewPhones(f.db, workspaceId)
  const grants = (await send()).json.grants as { id: string; allPhones: boolean; deviceNames: string[] }[]
  const phonesOf = (id: string) => grants.find(grant => grant.id === id)
  expect(phonesOf(forAll)?.allPhones).toBe(true)
  expect(phonesOf(forAll)?.deviceNames.toSorted()).toEqual(['HP Baru', 'Not selected', 'Selected'])
  expect(phonesOf(byOwner)).toMatchObject({ allPhones: false, deviceNames: ['Selected'] })

  // A revoked agent never gains anything.
  expect((await send({ action: 'revoke', delegationId: forAll })).status).toBe(200)
  await f.db.insert(workspaceDevices).values({ ...later, id: 'hp-terakhir', serial: 'TERAKHIR', name: 'HP Terakhir' })
  await includeNewPhones(f.db, workspaceId)
  expect(await f.db.select().from(agentDelegationDevices).where(eq(agentDelegationDevices.deviceId, 'hp-terakhir'))).toEqual([])
})

it('runs the real gateway composition directly without per-tap approval, returns 405 for GET, 503 when offline, and includes scope in WWW-Authenticate', async () => {
  vi.stubEnv('CREDENTIALS_SECRET', 'disposable-native-control-consent')
  const f = await fixture()
  const { tokens } = await controlGrant(f)
  const runtime = { binding, user: f.db, machine: f.db, authority: f.db }
  const native = (request: Request) => handleNativeControlGateway(request, runtime)

  // Missing bearer returns 401 with WWW-Authenticate carrying resource_metadata + scope="devices:control".
  const unauth = await native(new Request(`${origin}/api/agent-mcp/native`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
  expect(unauth.status).toBe(401)
  expect(unauth.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/agent-mcp/native", scope="devices:control"`)

  // GET without mcp-session-id returns 405 (Antigravity / StreamableHTTP SSE probe compatibility).
  const getProbe = await native(new Request(`${origin}/api/agent-mcp/native`, { method: 'GET', headers: { authorization: `Bearer ${tokens.accessToken}` } }))
  expect(getProbe.status).toBe(405)
  expect(getProbe.headers.get('allow')).toBe('POST, DELETE')

  // Connector offline returns 503 JSON-RPC error (NOT 401!).
  const initBody = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'test', version: '1' } } }
  const offlineInit = await handleNativeControlGateway(new Request(`${origin}/api/agent-mcp/native`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens.accessToken}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(initBody),
  }), runtime, { phonePatienceMs: 0 })
  expect(offlineInit.status).toBe(503)
  expect(await offlineInit.json()).toMatchObject({ jsonrpc: '2.0', id: 1, error: { code: -32000 } })

  // Now bring the connector session online and execute directly with ZERO per-tap browser approval.
  const session = await connectorSession(f)
  const machine = createNativeDbOperations({
    scope: { workspaceId, bridgeId: session.bridgeId, generation: session.generation }, now: () => f.now,
    transaction: run => f.scoped(run),
    authorize: async (tx, admission, now) => {
      const capabilities = nativeControlCapabilities(binding)
      await capabilities(tx, { admission, devices: [{ id: 'native-device', serial: 'PRIVATE-SERIAL', bridgeId: session.bridgeId }], principal: f.principal }, now)
    },
  })

  const client = new Client({ name: 'native-control-gateway-test', version: '1' })
  let handle: string | null = null
  try {
    const transport = new StreamableHTTPClientTransport(new URL(`${origin}/api/agent-mcp/native`), {
      requestInit: { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
      fetch: async (url, init) => {
        const response = await native(new Request(url, init))
        handle ??= response.headers.get('mcp-session-id')
        return response
      },
    })
    await client.connect(transport)
    expect(client.getInstructions()).toContain('"PRIVATE-SERIAL"')
    expect(client.getInstructions()).not.toContain('OTHER-SERIAL')
    expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(['mobile_type_keys'])

    const call = client.callTool({ name: 'mobile_type_keys', arguments: { device: 'PRIVATE-SERIAL', text: 'gateway direct text' } })
    const finish = (async () => {
      for (let attempt = 0; attempt < 200; attempt++) {
        const claim = await machine.poll({ workspaceId, bridgeId: session.bridgeId, generation: session.generation }, session)
        if (claim) {
          await machine.checkpoint({ workspaceId, bridgeId: session.bridgeId, generation: session.generation }, nativeClaimProof(claim))
          await machine.complete({ workspaceId, bridgeId: session.bridgeId, generation: session.generation }, nativeClaimProof(claim), { content: [{ type: 'text', text: 'gateway direct result' }], structuredContent: { intact: true } })
          return
        }
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      throw new Error('Expected a machine job for the direct queued call')
    })()
    const [result] = await Promise.all([call, finish])
    expect(result.content).toEqual([{ type: 'text', text: 'gateway direct result' }])
    expect(result.structuredContent).toEqual({ intact: true })

    // A forged/unknown session handle is rejected, and DELETE revokes the server session.
    expect((await native(new Request(`${origin}/api/agent-mcp/native`, { method: 'POST', headers: { authorization: `Bearer ${tokens.accessToken}`, 'mcp-session-id': `nmcp_${'x'.repeat(43)}`, 'mcp-protocol-version': LATEST_PROTOCOL_VERSION, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }) }))).status).toBe(404)
    const deleted = await native(new Request(`${origin}/api/agent-mcp/native`, { method: 'DELETE', headers: { authorization: `Bearer ${tokens.accessToken}`, 'mcp-session-id': handle!, 'mcp-protocol-version': LATEST_PROTOCOL_VERSION } }))
    expect(deleted.status).toBe(200)
    expect((await native(new Request(`${origin}/api/agent-mcp/native`, { method: 'POST', headers: { authorization: `Bearer ${tokens.accessToken}`, 'mcp-session-id': handle!, 'mcp-protocol-version': LATEST_PROTOCOL_VERSION, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/list' }) }))).status).toBe(404)
  } finally { await client.close() }
})
