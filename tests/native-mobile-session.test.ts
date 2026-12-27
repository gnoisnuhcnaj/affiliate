import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { NativeMobileMcp } from '@/connector/core/mobile-mcp-native'
import { nativeCatalogDigest, nativeValueDigest } from '@/connector/protocol/native-mobile-session'
import { NativeLinkError, createNativeConnectorClient, createNativeControlClient } from '@/connector/core/native-connector-client'
import { handleNativeConnectorRequest } from '@/lib/agent-mcp/native-connector-http'
import { runNativeConnectorOnce } from '@/connector/core/native-connector-runner'
import type { CommandReceipt } from '@/connector/core/command-store'

const tools = [{ name: 'mobile_install_app', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' }, path: { type: 'string' } }, required: ['device', 'path'] } }]
const scope = { workspaceId: 'workspace-a', bridgeId: 'bridge-a', generation: 2 }
const session = { ...scope, sessionId: 'session-a', catalogDigest: nativeCatalogDigest(tools), expiresAt: new Date(Date.now() + 60_000).toISOString() }
const command = { name: 'mobile_install_app', arguments: { device: 'ANDROID-A', path: 'approved.apk' } }
const claim = { session, jobId: 'native-job-a', claimToken: 'a'.repeat(43), expiresAt: session.expiresAt, digest: nativeValueDigest(command), command }

function fixture() {
  let live = true
  const events: string[] = []
  let receipt: CommandReceipt | null = null
  const release = vi.fn(async () => {})
  const lock = vi.fn(async () => release)
  const result = { content: [{ type: 'text' as const, text: 'native result' }], structuredContent: { unchanged: true } }
  const services = {
    verify: vi.fn(async (request: Request) => live && request.headers.get('authorization') === 'Bearer test-credential' ? scope : null),
    registerCatalog: vi.fn(async () => { events.push('catalog'); return session }),
    poll: vi.fn(async () => { events.push('poll'); return claim }),
    checkpoint: vi.fn(async () => { events.push('checkpoint'); if (!live) throw Error('Revoked'); return { ok: true as const } }),
    complete: vi.fn(async () => { events.push('complete'); return { ok: true as const } }),
  }
  const send: typeof fetch = async (url, init) => handleNativeConnectorRequest(new Request(url, init), services)
  const client = createNativeConnectorClient({ endpoint: 'https://example.test/private-native', credential: 'test-credential', binding: scope, fetch: send })
  const transport = {
    listTools: vi.fn(async (authorize: () => Promise<void>) => { await authorize(); return tools }),
    callTool: vi.fn(async (_name: string, _args: Record<string, unknown>, authorize: () => Promise<void>) => {
      await authorize(); events.push('native-dispatch'); return result
    }),
  }
  const deps = { client, transport, authorizeResources: vi.fn(async () => {}), store: { read: async () => receipt, save: async (_id: string, value: CommandReceipt) => { receipt = value; events.push(`receipt:${value.status}`) } }, lock, signal: new AbortController().signal }
  return { client, deps, services, events, result, release, lock, receipt: () => receipt, revoke: () => { live = false } }
}

it('routes catalog, claim, checkpoint and unchanged results through an authenticated HTTP boundary', async () => {
  const f = fixture()
  const registered = await f.client.registerCatalog(tools, f.deps.signal)
  expect(registered).toEqual(session)
  await expect(runNativeConnectorOnce(session, f.deps)).resolves.toEqual({ status: 'acknowledged' })
  expect(f.events).toEqual(['catalog','poll','receipt:started','checkpoint','native-dispatch','complete','receipt:acknowledged'])
  expect(f.services.complete).toHaveBeenCalledWith(scope, expect.objectContaining({ session, jobId: claim.jobId }), f.result)
  expect(f.release).toHaveBeenCalledOnce()
  await expect(runNativeConnectorOnce(session, f.deps)).rejects.toThrow(/replay/)
  expect(f.deps.transport.callTool).toHaveBeenCalledOnce()
})

it('rejects wrong workspace, generation, session, catalog and expired/mismatched claims before dispatch', async () => {
  for (const changed of [{ workspaceId: 'workspace-b' }, { generation: 3 }, { sessionId: 'old-session' }, { catalogDigest: 'f'.repeat(64) }]) {
    const f = fixture()
    f.services.poll.mockResolvedValueOnce({ ...claim, session: { ...session, ...changed } })
    await expect(runNativeConnectorOnce(session, f.deps)).rejects.toThrow()
    expect(f.deps.transport.callTool).not.toHaveBeenCalled()
    expect(f.lock).not.toHaveBeenCalled()
  }
  for (const changed of [{ expiresAt: new Date(1).toISOString() }, { digest: 'f'.repeat(64) }]) {
    const f = fixture()
    f.services.poll.mockResolvedValueOnce({ ...claim, ...changed })
    await expect(runNativeConnectorOnce(session, f.deps)).rejects.toThrow()
    expect(f.deps.transport.callTool).not.toHaveBeenCalled()
  }
})

it('denies revoked connector before reading the catalog or polling and again at dispatch', async () => {
  const f = fixture()
  f.revoke()
  await expect(f.client.registerCatalog(tools, f.deps.signal)).rejects.toThrow(/401/)
  expect(f.services.registerCatalog).not.toHaveBeenCalled()
  const g = fixture()
  g.deps.transport.callTool.mockImplementationOnce(async (_name, _args, authorize) => { g.revoke(); await authorize(); return g.result })
  await expect(runNativeConnectorOnce(session, g.deps)).rejects.toThrow(/401/)
  expect(g.events).not.toContain('native-dispatch')
  expect(g.services.complete).not.toHaveBeenCalled()
})

it('checks host resources before dispatch checkpoint and does not let resource verification rewrite a command', async () => {
  const f = fixture()
  f.deps.authorizeResources.mockImplementationOnce(async (...args: unknown[]) => {
    const copied = args[0] as typeof claim
    copied.command.arguments.path = 'changed.apk'
    throw new Error('File ownership withdrawn')
  })
  await expect(runNativeConnectorOnce(session, f.deps)).rejects.toThrow('File ownership withdrawn')
  expect(f.events).not.toContain('checkpoint')
  expect(f.events).not.toContain('native-dispatch')
  expect(f.release).toHaveBeenCalledOnce()
  expect(command.arguments.path).toBe('approved.apk')
})

it('hands over a finished result again when the website restarts, without repeating the action', async () => {
  const f = fixture()
  f.services.complete.mockRejectedValueOnce(new Error('Restarting')).mockRejectedValueOnce(new Error('Restarting'))
  await expect(runNativeConnectorOnce(session, { ...f.deps, resendDelayMs: 1 })).resolves.toEqual({ status: 'acknowledged' })
  expect(f.services.complete).toHaveBeenCalledTimes(3)
  expect(f.deps.transport.callTool).toHaveBeenCalledOnce()
  expect(f.release).toHaveBeenCalledOnce()
})

it('reports an unreachable website as a link problem only while nothing reached the phone', async () => {
  const f = fixture()
  f.services.poll.mockRejectedValueOnce(new Error('Restarting'))
  await expect(runNativeConnectorOnce(session, f.deps)).rejects.toBeInstanceOf(NativeLinkError)
  f.services.checkpoint.mockRejectedValueOnce(new Error('Restarting'))
  await expect(runNativeConnectorOnce(session, f.deps)).rejects.toBeInstanceOf(NativeLinkError)
  expect(f.events).not.toContain('native-dispatch')

  // Gone for the whole lease: the phone has acted, so this must not look like a harmless retry.
  const lost = fixture()
  lost.services.complete.mockRejectedValue(new Error('Down'))
  const until = Date.now() + 40
  const failure = await runNativeConnectorOnce(session, { ...lost.deps, resendDelayMs: 1, now: () => Date.now() < until ? Date.now() : Date.parse(session.expiresAt) }).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(Error)
  expect(failure).not.toBeInstanceOf(NativeLinkError)
  expect(lost.release).not.toHaveBeenCalled()
  expect(lost.deps.transport.callTool).toHaveBeenCalledOnce()

  const offline = createNativeConnectorClient({ endpoint: 'https://example.test/private-native', credential: 'synthetic', binding: scope, fetch: async () => { throw new TypeError('fetch failed') } })
  await expect(offline.registerCatalog(tools, new AbortController().signal)).rejects.toBeInstanceOf(NativeLinkError)
  const revoked = createNativeConnectorClient({ endpoint: 'https://example.test/private-native', credential: 'synthetic', binding: scope, fetch: async () => new Response(null, { status: 401 }) })
  await expect(revoked.registerCatalog(tools, new AbortController().signal)).rejects.not.toBeInstanceOf(NativeLinkError)
})

it('retains receipt and mutex on lost completion instead of replaying a native action', async () => {
  const f = fixture()
  const deps = { ...f.deps, client: { ...f.client, complete: vi.fn(async () => { throw new Error('ACK refused') }) } }
  await expect(runNativeConnectorOnce(session, deps)).rejects.toThrow(/ACK refused/)
  expect(f.receipt()).toMatchObject({ status: 'started' })
  expect(f.release).not.toHaveBeenCalled()
  await expect(runNativeConnectorOnce(session, deps)).rejects.toThrow(/replay/)
  expect(f.deps.transport.callTool).toHaveBeenCalledOnce()
})

it('connects HTTP claim execution to the real SDK stdio native backend without direct local shortcuts', async () => {
  const native = new NativeMobileMcp({ nodeExecutable: process.execPath, serverScript: path.resolve('tests/helpers/native-mobile-mcp.mjs'), cwd: process.cwd() })
  const f = fixture()
  try {
    await native.connect()
    const discovered = await native.listTools(async () => {})
    const bound = { ...session, catalogDigest: nativeCatalogDigest(discovered) }
    const job = { ...claim, session: bound }
    f.services.registerCatalog.mockResolvedValueOnce(bound)
    f.services.poll.mockResolvedValueOnce(job)
    const registered = await f.client.registerCatalog(discovered, f.deps.signal)
    await expect(runNativeConnectorOnce(registered, { ...f.deps, transport: native })).resolves.toEqual({ status: 'acknowledged' })
    expect(f.services.complete).toHaveBeenCalledWith(scope, expect.objectContaining({ session: bound }), expect.objectContaining({
      content: [{ type: 'text', text: JSON.stringify({ name: command.name, arguments: command.arguments }) }],
      structuredContent: { native: true }, _meta: { original: 'preserved' },
    }))
  } finally { await native.close() }
})

it('treats catalog order as insignificant, but schema changes as a new catalog', () => {
  const other = { name: 'mobile_cloud_native', inputSchema: { type: 'object' as const, properties: {} } }
  expect(nativeCatalogDigest([...tools, other])).toBe(nativeCatalogDigest([other, ...tools]))
  expect(nativeCatalogDigest(tools)).not.toBe(nativeCatalogDigest([{ ...tools[0], description: 'New upstream contract' }]))
  expect(() => nativeCatalogDigest([...tools, ...tools])).toThrow(/Duplicate/)
  expect(() => nativeValueDigest({ value: undefined })).toThrow(/JSON/)
})

it('rejects a server catalog reply for another credential binding and caller scope changes before sending', async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json({ ...session, workspaceId: 'wrong' }))
  const client = createNativeConnectorClient({ endpoint: 'https://example.test/private-native', credential: 'synthetic', binding: scope, fetch: send })
  const signal = new AbortController().signal
  await expect(client.registerCatalog(tools, signal)).rejects.toThrow(/scope mismatch/)
  send.mockClear()
  await expect(client.poll({ ...session, bridgeId: 'wrong' }, signal)).rejects.toThrow(/scope mismatch/)
  expect(send).not.toHaveBeenCalled()
})

it('rejects untrusted endpoints, redirects, and oversized streamed responses without retries', async () => {
  expect(() => createNativeConnectorClient({ endpoint: 'http://example.test/native', credential: 'secret', binding: scope })).toThrow(/HTTPS/)
  expect(() => createNativeConnectorClient({ endpoint: 'https://user:secret@example.test/native', credential: 'secret', binding: scope })).toThrow(/HTTPS/)
  expect(() => createNativeConnectorClient({ endpoint: 'https://example.test/native', credential: 'bad\nheader', binding: scope })).toThrow(/credential/)
  for (const response of [
    new Response(null, { status: 302, headers: { location: 'https://other.test' } }),
    new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(16 * 1024 * 1024 + 1)); controller.close() } }), { headers: { 'content-type': 'application/json' } }),
  ]) {
    const send = vi.fn<typeof fetch>(async () => response)
    const client = createNativeConnectorClient({ endpoint: 'https://example.test/private-native', credential: 'synthetic', binding: scope, fetch: send })
    await expect(client.registerCatalog(tools, new AbortController().signal)).rejects.toThrow()
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit' })
  }
})

it('keeps a caller from changing the expected session while polling', async () => {
  const mutable = { ...session }
  const send = vi.fn<typeof fetch>(async () => {
    mutable.sessionId = 'attacker-selected-session'
    return Response.json({ claim: { ...claim, session: { ...session, sessionId: 'attacker-selected-session' } } })
  })
  const client = createNativeConnectorClient({ endpoint: 'https://example.test/private-native', credential: 'synthetic', binding: scope, fetch: send })
  await expect(client.poll(mutable, new AbortController().signal)).rejects.toThrow(/session changed/)
})

it('rejects cross-workspace request scope and modified catalog before invoking server operations', async () => {
  const f = fixture()
  const request = (body: unknown) => new Request('https://example.test/private-native', { method: 'POST', headers: { authorization: 'Bearer test-credential', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  expect((await handleNativeConnectorRequest(request({ action: 'poll', session: { ...session, workspaceId: 'workspace-b' } }), f.services)).status).toBe(403)
  expect(f.services.poll).not.toHaveBeenCalled()
  expect((await handleNativeConnectorRequest(request({ action: 'catalog', tools, catalogDigest: 'f'.repeat(64) }), f.services)).status).toBe(400)
  expect(f.services.registerCatalog).not.toHaveBeenCalled()
})

it('pins control sessions to the bridge embedded in the machine credential and rejects another bridge', async () => {
  const credential = `wbridge_${'b'.repeat(21)}_${'c'.repeat(43)}`
  const bridgeId = 'b'.repeat(21)
  const bound = { ...session, bridgeId }
  const services = {
    verify: vi.fn(async () => ({ workspaceId: session.workspaceId, bridgeId, generation: session.generation })),
    registerCatalog: vi.fn(async () => bound),
    poll: vi.fn(async () => null),
    checkpoint: vi.fn(async () => ({ ok: true as const })),
    complete: vi.fn(async () => ({ ok: true as const })),
  }
  const send: typeof fetch = async (url, init) => handleNativeConnectorRequest(new Request(url, init), services)
  const client = createNativeControlClient({ endpoint: 'https://example.test/api/internal-native', credential, fetch: send })
  const signal = new AbortController().signal
  // No local workspace/generation is trusted before the authenticated catalog reply.
  await expect(client.poll(bound, signal)).rejects.toThrow(/not registered/)
  expect(services.poll).not.toHaveBeenCalled()
  await expect(client.registerCatalog(tools, signal)).resolves.toEqual(bound)
  await expect(client.poll(bound, signal)).resolves.toBeNull()
  expect(services.poll).toHaveBeenCalledOnce()
  // A catalog reply for another bridge is rejected even if it is otherwise well formed.
  const otherBridge = { ...session, bridgeId: 'd'.repeat(21) }
  const forged = createNativeControlClient({ endpoint: 'https://example.test/api/internal-native', credential, fetch: async () => Response.json(otherBridge) })
  await expect(forged.registerCatalog(tools, signal)).rejects.toThrow(/credential/)
  // The real HTTP handler refuses the same mismatch before it reaches the connector.
  services.registerCatalog.mockResolvedValueOnce(otherBridge)
  const rejected = createNativeControlClient({ endpoint: 'https://example.test/api/internal-native', credential, fetch: send })
  await expect(rejected.registerCatalog(tools, signal)).rejects.toThrow(/HTTP 503/)
  expect(() => createNativeControlClient({ endpoint: 'http://example.test/api/internal-native', credential })).toThrow(/HTTPS/)
  expect(() => createNativeControlClient({ endpoint: 'https://example.test/api/internal-native', credential: 'not-a-machine-credential' })).toThrow()
})
