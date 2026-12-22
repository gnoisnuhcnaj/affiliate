import { createHash } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { sql } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import type { DbConnection } from '@/db'

// PGlite uses a single owner role; swap the role-ownership guard while keeping real workspace
// context resolution and RLS GUC scoping intact. Real restricted-role SQL enforcement is
// verified separately in tests/workspace-postgres.integration.ts on disposable PostgreSQL 17.
vi.mock('@/lib/workspaces/transaction', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/workspaces/transaction')>()
  const { resolveWorkspaceContext } = await import('@/lib/workspaces/context')
  const { sql: drizzleSql } = await import('drizzle-orm')
  return {
    ...actual,
    withWorkspaceTransaction: async <T>(
      db: DbConnection,
      principal: Parameters<typeof resolveWorkspaceContext>[1],
      workspaceId: string,
      run: (tx: DbConnection) => Promise<T>,
    ) =>
      db.transaction(async transaction => {
        const tx = transaction as DbConnection
        const context = await resolveWorkspaceContext(tx, principal, workspaceId)
        if (!context) throw new Error('Akses workspace ditolak')
        await tx.execute(drizzleSql`select set_config('app.workspace_id', ${context.workspaceId}, true)`)
        return run(tx)
      }),
  }
})

import {
  iamOrganizations, iamApplications, iamIdentities, iamMemberships, iamGrants, iamPrincipalMappings,
  teamMembers, workspaces, workspaceMembers, workspaceBridges, workspaceDevices,
} from '@/db/schema'
import { parseAgentAuthorizationRequest } from '@/lib/agent-auth/authorize'
import { agentConsentCallback } from '@/lib/agent-auth/callback'
import { beginAgentConsent, decideAgentConsent } from '@/lib/agent-auth/consent'
import { AGENT_CONTROL_SCOPE, AGENT_CONTROL_TTL_MS } from '@/lib/agent-auth/contract'
import { revokeAgentDelegation } from '@/lib/agent-auth/delegations'
import { handleAgentTokenRequest } from '@/lib/agent-auth/http'
import { handleNativeControlDcr } from '@/lib/agent-mcp/native-control-dcr'
import { handleNativeControlGateway } from '@/lib/agent-mcp/native-control-gateway'
import { nativeControlCapabilities } from '@/lib/agent-mcp/native-control-consent'
import { nativeGrantAuthorizer } from '@/lib/agent-mcp/native-user-runtime'
import type { NativeControlBinding } from '@/lib/agent-mcp/native-control-policy'
import { createNativeDbOperations } from '@/lib/workspaces/native-mobile-db'
import { FileCommandStore } from '@/connector/core/command-store'
import { createNativeControlAuthorizer, createNativeControlRunner, createNativeHostLock } from '@/connector/core/native-control-host'
import type { NativeConnectorClient } from '@/connector/core/native-connector-client'
import { nativeCatalogDigest } from '@/connector/protocol/native-mobile-session'

const tempDirs: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

const origin = 'https://example.test'
const workspaceId = 'e2e-workspace'
const bridgeId = 'e2e-bridge-0000000001'
const delegatedSerial = 'DELEGATED-ANDROID-1'
const otherSerial = 'OTHER-PLUGGED-PHONE-2'
const runtimePlatform: 'win32' | 'posix' = process.platform === 'win32' ? 'win32' : 'posix'

const e2eTools: Tool[] = [
  { name: 'mobile_list_available_devices', inputSchema: { type: 'object', properties: {} } },
  { name: 'mobile_list_elements_on_screen', inputSchema: { type: 'object', properties: { device: { type: 'string' } }, required: ['device'] } },
  { name: 'mobile_click_on_screen_at_coordinates', inputSchema: { type: 'object', properties: { device: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['device', 'x', 'y'] } },
  { name: 'mobile_swipe_on_screen', inputSchema: { type: 'object', properties: { device: { type: 'string' }, direction: { type: 'string' } }, required: ['device', 'direction'] } },
  { name: 'mobile_type_keys', inputSchema: { type: 'object', properties: { device: { type: 'string' }, text: { type: 'string' } }, required: ['device', 'text'] } },
  { name: 'mobile_take_screenshot', inputSchema: { type: 'object', properties: { device: { type: 'string' } }, required: ['device'] } },
  { name: 'mobile_batch_commands', inputSchema: { type: 'object', properties: { device: { type: 'string' }, steps: { type: 'array' } }, required: ['device', 'steps'] } },
  { name: 'mobile_start_screen_recording', inputSchema: { type: 'object', properties: { device: { type: 'string' }, output: { type: 'string' } }, required: ['device'] } },
  { name: 'mobile_stop_screen_recording', inputSchema: { type: 'object', properties: { device: { type: 'string' } }, required: ['device'] } },
  { name: 'mobile_save_screenshot', inputSchema: { type: 'object', properties: { device: { type: 'string' }, saveTo: { type: 'string' } }, required: ['device', 'saveTo'] } },
]

async function setupE2eEnvironment() {
  vi.stubEnv('CREDENTIALS_SECRET', 'e2e-native-mcp-clients-secret-key')
  const baseDir = await realpath(await mkdtemp(path.join(tmpdir(), 'native-mcp-e2e-')))
  tempDirs.push(baseDir)
  const agentWorkspace = path.join(baseDir, 'agent-workspace')
  const receiptDir = path.join(baseDir, 'command-receipts')
  const lockDir = path.join(baseDir, 'host-lock')
  await import('node:fs/promises').then(fs => fs.mkdir(agentWorkspace, { recursive: true, mode: 0o700 }))

  const db = await createTestDb()
  const principal = {
    identityId: 'e2e-human',
    issuer: 'https://auth.example.test/auth/v1',
    subject: '00000000-0000-4000-8000-000000000099',
    staffId: 'e2e-staff',
    applicationId: 'e2e-app',
    realm: 'staff' as const,
  }
  await db.insert(iamOrganizations).values({ id: 'e2e-org', name: 'E2E Org' })
  await db.insert(iamApplications).values({ id: principal.applicationId, name: 'E2E App' })
  await db.insert(iamIdentities).values({ id: principal.identityId, issuer: principal.issuer, subject: principal.subject, realm: 'staff', username: 'e2e-operator', email: 'e2e@example.test', state: 'provisioned' })
  await db.insert(teamMembers).values({ id: principal.staffId, name: 'E2E Operator', type: 'human', status: 'active', role: 'admin', accountLevel: 'admin', canManageDeviceConnections: true, pagePermissions: { '/accounts': 'manage' } })
  await db.insert(iamMemberships).values({ organizationId: 'e2e-org', identityId: principal.identityId, role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: 'e2e-org', applicationId: principal.applicationId, identityId: principal.identityId })
  await db.insert(iamPrincipalMappings).values({ id: 'e2e-mapping', organizationId: 'e2e-org', applicationId: principal.applicationId, identityId: principal.identityId, realm: 'staff', staffId: principal.staffId })
  await db.insert(workspaces).values({ id: workspaceId, organizationId: 'e2e-org', applicationId: principal.applicationId, name: 'E2E Workspace' })
  await db.insert(workspaceMembers).values({ workspaceId, organizationId: 'e2e-org', applicationId: principal.applicationId, identityId: principal.identityId, mappingId: 'e2e-mapping' })
  await db.insert(workspaceBridges).values({ id: bridgeId, workspaceId, hostId: 'e2e-windows-host', name: 'Office Windows PC', credentialHash: 'a'.repeat(64) })
  await db.insert(workspaceDevices).values([
    { id: 'e2e-device-1', workspaceId, bridgeId, serial: delegatedSerial, name: 'Pixel Delegated', state: 'device', lastSeenAt: new Date().toISOString() },
    { id: 'e2e-device-2', workspaceId, bridgeId, serial: otherSerial, name: 'Pixel Private', state: 'device', lastSeenAt: new Date().toISOString() },
  ])

  const binding: NativeControlBinding = {
    workspaceId,
    organizationId: 'e2e-org',
    applicationId: principal.applicationId,
    origin,
    platform: runtimePlatform,
    cwd: agentWorkspace,
  }
  const scoped = <T>(run: (tx: DbConnection) => Promise<T>) =>
    db.transaction(async tx => {
      await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
      return run(tx as DbConnection)
    })

  // Wire real server-side native DB operations behind the connector client seam.
  const scope = { workspaceId, bridgeId, generation: 1 }
  const dbOps = createNativeDbOperations({
    scope,
    transaction: scoped,
    authorize: nativeGrantAuthorizer(origin, nativeControlCapabilities(binding)),
  })
  const connectorClient: NativeConnectorClient = {
    registerCatalog: async tools => dbOps.registerCatalog(scope, [...tools], nativeCatalogDigest(tools)),
    poll: async session => dbOps.poll(scope, session),
    checkpoint: async proof => { await dbOps.checkpoint(scope, proof) },
    complete: async (proof, result) => { await dbOps.complete(scope, proof, result) },
  }

  // Simulated local Mobile MCP child transport executing directly against the delegated phone & workspace.
  const executedCalls: Array<{ name: string; arguments: Record<string, unknown> }> = []
  const transport = {
    listTools: async (authorize: () => Promise<void>) => {
      await authorize()
      return structuredClone(e2eTools)
    },
    callTool: async (name: string, args: Record<string, unknown>, authorize: (call: { tool: Tool; arguments: Record<string, unknown> }) => Promise<void>): Promise<CallToolResult> => {
      const tool = e2eTools.find(item => item.name === name)
      if (!tool) throw new Error(`Unknown tool ${name}`)
      await authorize({ tool, arguments: args })
      executedCalls.push({ name, arguments: structuredClone(args) })
      switch (name) {
        case 'mobile_list_available_devices':
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                devices: [
                  { id: delegatedSerial, name: 'Pixel Delegated', platform: 'android', type: 'real', state: 'online' },
                  { id: otherSerial, name: 'Pixel Private', platform: 'android', type: 'real', state: 'online' },
                ],
              }),
            }],
          }
        case 'mobile_list_elements_on_screen':
          return { content: [{ type: 'text', text: JSON.stringify({ elements: [{ text: 'Post', x: 120, y: 340 }] }) }] }
        case 'mobile_click_on_screen_at_coordinates':
          return { content: [{ type: 'text', text: `Clicked (${args.x}, ${args.y})` }] }
        case 'mobile_swipe_on_screen':
          return { content: [{ type: 'text', text: `Swiped ${args.direction}` }] }
        case 'mobile_type_keys':
          return { content: [{ type: 'text', text: `Typed ${args.text}` }] }
        case 'mobile_take_screenshot':
          return { content: [{ type: 'image', data: Buffer.from('fake-png-bytes').toString('base64'), mimeType: 'image/png' }] }
        case 'mobile_batch_commands':
          return { content: [{ type: 'text', text: `Executed ${(args.steps as unknown[]).length} steps` }] }
        case 'mobile_start_screen_recording':
          return { content: [{ type: 'text', text: 'Recording started' }] }
        case 'mobile_stop_screen_recording':
          return { content: [{ type: 'text', text: 'Recording stopped' }] }
        case 'mobile_save_screenshot': {
          const target = path.resolve(agentWorkspace, String(args.saveTo))
          await writeFile(target, 'sandboxed-screenshot-bytes')
          return { content: [{ type: 'text', text: `Saved screenshot to ${args.saveTo}` }] }
        }
        default:
          return { content: [{ type: 'text', text: 'ok' }] }
      }
    },
  }

  const runner = createNativeControlRunner({
    client: connectorClient,
    transport,
    store: new FileCommandStore(receiptDir),
    lock: createNativeHostLock(lockDir),
    selectedSerial: delegatedSerial,
    pollDelayMs: 10,
    authorizeResources: createNativeControlAuthorizer({
      selectedSerial: delegatedSerial,
      cwd: agentWorkspace,
      platform: runtimePlatform,
      verifyDevice: async () => {},
    }),
  })

  const runtime = { binding, user: db, machine: db, authority: db }
  return { db, principal, binding, runtime, scoped, runner, executedCalls, agentWorkspace }
}

describe('End-to-end Remote Mobile MCP multi-client interoperability (ADR-0074)', () => {
  it('completes DCR, ephemeral loopback OAuth, full direct tool execution, refresh rotation on same mcp-session-id, and instant revocation', async () => {
    const env = await setupE2eEnvironment()

    // -------------------------------------------------------------------------
    // Requirement 1: Claude Code / Antigravity / Codex OAuth & DCR compatibility
    // -------------------------------------------------------------------------
    const dcrRes = await handleNativeControlDcr(
      new Request(`${origin}/api/agent-mcp/native/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Claude Code / Antigravity / Codex',
          redirect_uris: ['http://localhost:54321/callback', 'http://127.0.0.1:55555/callback'],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      }),
      env.db,
      workspaceId,
      { transaction: env.scoped },
    )
    expect(dcrRes.status).toBe(201)
    const registeredClient = await dcrRes.json() as { client_id: string; redirect_uris: string[] }
    expect(registeredClient.client_id).toMatch(/^dcr_/)

    // Helper running full PKCE authorize -> consent -> token exchange with ephemeral loopback ports,
    // omitted resource, prompt=consent, scope="devices:control offline_access", and client_secret="".
    async function runOAuthFlow(ephemeralRedirectUri: string, state: string) {
      const verifier = `e2e-pkce-verifier-${state}-${'v'.repeat(32)}`
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      const authQuery = new URLSearchParams({
        response_type: 'code',
        client_id: registeredClient.client_id,
        redirect_uri: ephemeralRedirectUri,
        scope: 'devices:control offline_access',
        prompt: 'consent',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        // Intentionally omitting `resource` (Claude Code / Antigravity / Codex behavior).
      })
      const parsedAuth = parseAgentAuthorizationRequest(
        new Request(`${origin}/api/agent-mcp/native/authorize?${authQuery}`),
        origin,
        AGENT_CONTROL_SCOPE,
      )
      expect(parsedAuth.scope).toBe(AGENT_CONTROL_SCOPE)
      expect(parsedAuth.resource).toBe(`${origin}/api/agent-mcp/native`)

      const consent = await env.scoped(tx =>
        beginAgentConsent(tx, env.principal, workspaceId, origin, parsedAuth, Date.now(), AGENT_CONTROL_SCOPE),
      )
      const expiresAt = new Date(Date.now() + AGENT_CONTROL_TTL_MS).toISOString()
      const decision = await env.scoped(tx =>
        decideAgentConsent(
          tx,
          env.principal,
          workspaceId,
          origin,
          { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['e2e-device-1'], expiresAt },
          Date.now(),
          AGENT_CONTROL_SCOPE,
        ),
      )
      if (decision.decision !== 'approved') throw new Error('Expected approval decision')
      const callbackUrl = new URL(agentConsentCallback(decision))
      expect(callbackUrl.origin + callbackUrl.pathname).toBe(ephemeralRedirectUri)
      expect(callbackUrl.searchParams.get('state')).toBe(state)
      const code = callbackUrl.searchParams.get('code')
      if (!code) throw new Error('Missing authorization code')

      const tokenRes = await handleAgentTokenRequest(
        new Request(`${origin}/api/agent-mcp/native/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: registeredClient.client_id,
            client_secret: '', // Empty secret sent by some public OAuth clients.
            code,
            code_verifier: verifier,
            redirect_uri: ephemeralRedirectUri,
            // Intentionally omitting `resource`.
          }),
        }),
        env.db,
        origin,
        AGENT_CONTROL_SCOPE,
      )
      expect(tokenRes.status).toBe(200)
      const tokens = await tokenRes.json() as { access_token: string; refresh_token: string; scope: string; expires_in: number }
      expect(tokens.scope).toBe(AGENT_CONTROL_SCOPE)
      expect(tokens.access_token).toMatch(/^agt1_/)
      expect(tokens.refresh_token).toMatch(/^agr1_/)
      return { delegationId: decision.delegationId, ...tokens }
    }

    // Prove both ephemeral localhost port (61111 vs registered 54321) and ephemeral 127.0.0.1 port (62222 vs registered 55555).
    const codexSession = await runOAuthFlow('http://127.0.0.1:62222/callback', 'codex-state')
    expect(codexSession.access_token).toMatch(/^agt1_/)
    const primarySession = await runOAuthFlow('http://localhost:61111/callback', 'claude-antigravity-state')

    let activeAccessToken = primarySession.access_token
    const gateway = (request: Request) => handleNativeControlGateway(request, env.runtime)

    // Pre-init GET SSE probe returns 405 (Antigravity compatibility).
    const sseProbe = await gateway(new Request(`${origin}/api/agent-mcp/native`, {
      method: 'GET',
      headers: { authorization: `Bearer ${activeAccessToken}` },
    }))
    expect(sseProbe.status).toBe(405)
    expect(sseProbe.headers.get('allow')).toBe('POST, DELETE')

    // -------------------------------------------------------------------------
    // Requirement 2: Real SDK Client + createNativeControlRunner end-to-end
    // execution with ZERO per-tap browser approval
    // -------------------------------------------------------------------------
    const runnerAbort = new AbortController()
    await env.runner.start(runnerAbort.signal)
    const pumpLoop = (async () => {
      while (!runnerAbort.signal.aborted) {
        try {
          const tick = await env.runner.runOnce(runnerAbort.signal)
          if (tick.delay > 0) await new Promise(resolve => setTimeout(resolve, tick.delay))
        } catch {
          if (runnerAbort.signal.aborted) return
          await new Promise(resolve => setTimeout(resolve, 10))
        }
      }
    })()

    const client = new Client({ name: 'e2e-multi-client', version: '1.0.0' })
    let mcpSessionId: string | null = null
    try {
      const transport = new StreamableHTTPClientTransport(new URL(`${origin}/api/agent-mcp/native`), {
        fetch: async (url, init) => {
          const headers = new Headers(init?.headers)
          headers.set('Authorization', `Bearer ${activeAccessToken}`)
          const response = await gateway(new Request(url, { ...init, headers }))
          mcpSessionId ??= response.headers.get('mcp-session-id')
          return response
        },
      })
      await client.connect(transport)
      expect(mcpSessionId).toMatch(/^nmcp_/)
      expect(client.getInstructions()).toContain(JSON.stringify(delegatedSerial))
      expect(client.getInstructions()).not.toContain(otherSerial)

      // Omitted mcp-protocol-version defaults cleanly to '2025-03-26'.
      const noVersionList = await gateway(new Request(`${origin}/api/agent-mcp/native`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${activeAccessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-session-id': mcpSessionId!,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'no-version-list', method: 'tools/list' }),
      }))
      expect(noVersionList.status).toBe(200)
      const noVersionJson = await noVersionList.json() as { result: { tools: Tool[] } }
      expect(noVersionJson.result.tools.map(t => t.name)).toContain('mobile_list_available_devices')

      // (a) mobile_list_available_devices strictly filtered to the 1 delegated Android serial.
      const devicesRes = await client.callTool({ name: 'mobile_list_available_devices', arguments: {} })
      expect(devicesRes.isError).toBeFalsy()
      const devicesText = (devicesRes.content as Array<{ type: string; text?: string }>)[0]?.text
      expect(JSON.parse(devicesText ?? '{}')).toEqual({
        devices: [{ id: delegatedSerial, name: 'Pixel Delegated', platform: 'android', type: 'real', state: 'online' }],
      })

      // (b) Interactive actions execute directly without per-tap approval.
      const elementsRes = await client.callTool({ name: 'mobile_list_elements_on_screen', arguments: { device: delegatedSerial } })
      expect(elementsRes.isError).toBeFalsy()
      expect((elementsRes.content as Array<{ type: string; text?: string }>)[0]?.text).toContain('Post')

      const clickRes = await client.callTool({ name: 'mobile_click_on_screen_at_coordinates', arguments: { device: delegatedSerial, x: 120, y: 340 } })
      expect((clickRes.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Clicked (120, 340)')

      const swipeRes = await client.callTool({ name: 'mobile_swipe_on_screen', arguments: { device: delegatedSerial, direction: 'up' } })
      expect((swipeRes.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Swiped up')

      const typeRes = await client.callTool({ name: 'mobile_type_keys', arguments: { device: delegatedSerial, text: 'Halo Livou' } })
      expect((typeRes.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Typed Halo Livou')

      const shotRes = await client.callTool({ name: 'mobile_take_screenshot', arguments: { device: delegatedSerial } })
      expect(shotRes.isError).toBeFalsy()
      expect((shotRes.content as Array<{ type: string; mimeType?: string }>)[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })

      const batchRes = await client.callTool({
        name: 'mobile_batch_commands',
        arguments: {
          device: delegatedSerial,
          steps: [
            { name: 'mobile_click_on_screen_at_coordinates', arguments: { x: 10, y: 20 } },
            { name: 'mobile_type_keys', arguments: { text: 'batch' } },
          ],
        },
      })
      expect((batchRes.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Executed 2 steps')

      // (c) Screen recording lifecycle on delegated device.
      const recStart = await client.callTool({ name: 'mobile_start_screen_recording', arguments: { device: delegatedSerial, output: 'demo.mp4' } })
      expect((recStart.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Recording started')
      const recStop = await client.callTool({ name: 'mobile_stop_screen_recording', arguments: { device: delegatedSerial } })
      expect((recStop.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Recording stopped')

      // (d) Sandboxed workspace files: relative "snap.png" succeeds inside agent-workspace; "../escape.png" is rejected!
      const saveOk = await client.callTool({ name: 'mobile_save_screenshot', arguments: { device: delegatedSerial, saveTo: 'snap.png' } })
      expect(saveOk.isError).toBeFalsy()
      expect(await readFile(path.join(env.agentWorkspace, 'snap.png'), 'utf8')).toBe('sandboxed-screenshot-bytes')

      const saveEscape = await client.callTool({ name: 'mobile_save_screenshot', arguments: { device: delegatedSerial, saveTo: '../escape.png' } })
      expect(saveEscape.isError).toBe(true)
      expect(env.executedCalls.some(c => c.name === 'mobile_save_screenshot' && c.arguments.saveTo === '../escape.png')).toBe(false)

      // -----------------------------------------------------------------------
      // Requirement 3: OAuth Refresh Token Rotation mid-session keeps SAME mcp-session-id alive!
      // -----------------------------------------------------------------------
      const rotateRes = await handleAgentTokenRequest(
        new Request(`${origin}/api/agent-mcp/native/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: registeredClient.client_id,
            client_secret: '',
            refresh_token: primarySession.refresh_token,
            scope: 'devices:control offline_access',
          }),
        }),
        env.db,
        origin,
        AGENT_CONTROL_SCOPE,
      )
      expect(rotateRes.status).toBe(200)
      const rotated = await rotateRes.json() as { access_token: string; refresh_token: string }
      expect(rotated.access_token).not.toBe(primarySession.access_token)
      expect(rotated.refresh_token).not.toBe(primarySession.refresh_token)

      // Swap the bearer token in-place while the SDK client retains its original mcp-session-id!
      activeAccessToken = rotated.access_token
      const afterRotateRes = await client.callTool({
        name: 'mobile_type_keys',
        arguments: { device: delegatedSerial, text: 'after refresh rotation' },
      })
      expect(afterRotateRes.isError).toBeFalsy()
      expect((afterRotateRes.content as Array<{ type: string; text?: string }>)[0]?.text).toBe('Typed after refresh rotation')

      // -----------------------------------------------------------------------
      // Requirement 4: Instant Revocation blocks the next tool call immediately with 401 + WWW-Authenticate
      // -----------------------------------------------------------------------
      await env.scoped(tx => revokeAgentDelegation(tx, env.principal, workspaceId, primarySession.delegationId))
      const revokedCall = await gateway(new Request(`${origin}/api/agent-mcp/native`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${activeAccessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-session-id': mcpSessionId!,
          'mcp-protocol-version': '2025-03-26',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'post-revoke-call',
          method: 'tools/call',
          params: { name: 'mobile_type_keys', arguments: { device: delegatedSerial, text: 'must not run' } },
        }),
      }))
      expect(revokedCall.status).toBe(401)
      expect(revokedCall.headers.get('www-authenticate')).toBe(
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/agent-mcp/native", scope="devices:control"`,
      )
      expect(env.executedCalls.some(c => c.arguments.text === 'must not run')).toBe(false)
    } finally {
      runnerAbort.abort()
      await client.close()
      await pumpLoop
    }
  })
})
