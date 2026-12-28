import { expect, it, vi } from 'vitest'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js'
import { NativeAuthError, NativeConnectorUnavailableError } from '@/lib/agent-mcp/native-client-sessions'
import { handleNativeLifecycle } from '@/lib/agent-mcp/native-lifecycle'
import type { NativeMobileSession } from '@/connector/protocol/native-mobile-session'

const session: NativeMobileSession = { workspaceId: 'workspace-a', bridgeId: 'bridge-a', generation: 1, sessionId: 'connector-a', catalogDigest: 'a'.repeat(64), expiresAt: new Date(Date.now() + 60_000).toISOString() }
function fixture() {
  let active = false
  const store = {
    issue: vi.fn(async () => { active = true; return { handle: `nmcp_${'h'.repeat(43)}`, clientSessionId: 'server-session', connectorSession: session } }),
    resolve: vi.fn(async (_token: string, handle: string) => active && handle === `nmcp_${'h'.repeat(43)}` ? { clientSessionId: 'server-session', connectorSession: session } : null),
    revoke: vi.fn(async () => { active = false }),
  }
  const options = { origin: 'https://example.test', store, selectConnector: vi.fn(async () => session), dispatch: vi.fn(async () => Response.json({ result: {} })) }
  const request = (method: string, body?: unknown, handle?: string, version = LATEST_PROTOCOL_VERSION) => new Request('https://example.test/api/native', { method, headers: { authorization: `Bearer agt1_${'t'.repeat(43)}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(handle ? { 'mcp-session-id': handle, 'mcp-protocol-version': version } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const init = { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'test', version: '1' } } }
  return { options, request, init }
}
it('issues a standard initialize session header and terminates it with DELETE', async () => {
  const f = fixture()
  const initialized = await handleNativeLifecycle(f.request('POST', f.init), f.options)
  expect(initialized.status).toBe(200)
  const handle = initialized.headers.get('mcp-session-id')!
  expect((await initialized.json()).result.protocolVersion).toBe(LATEST_PROTOCOL_VERSION)
  expect((await handleNativeLifecycle(f.request('POST', { jsonrpc: '2.0', method: 'notifications/initialized' }, handle), f.options)).status).toBe(200)
  expect(f.options.dispatch).toHaveBeenCalledOnce()
  expect((await handleNativeLifecycle(f.request('GET', undefined, handle), f.options)).status).toBe(405)
  expect((await handleNativeLifecycle(f.request('DELETE', undefined, handle), f.options)).status).toBe(200)
  expect((await handleNativeLifecycle(f.request('POST', {}, handle), f.options)).status).toBe(404)
})
it('returns only trusted initialization instructions after connector and user authorization', async () => {
  const f = fixture()
  const instructions = vi.fn(async () => 'Authorized device: DEVICE-A; request approval before every command.')
  const response = await handleNativeLifecycle(f.request('POST', f.init), { ...f.options, initializationInstructions: instructions })
  expect(response.status).toBe(200)
  expect((await response.json()).result.instructions).toBe('Authorized device: DEVICE-A; request approval before every command.')
  expect(instructions).toHaveBeenCalledWith(`agt1_${'t'.repeat(43)}`, session)
})
it('never allocates sessions for tools/call without initialization or for malformed requests', async () => {
  const f = fixture()
  for (const body of [{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {} }, { ...f.init, id: null }, { ...f.init, jsonrpc: '1.0' }]) {
    expect((await handleNativeLifecycle(f.request('POST', body), f.options)).status).toBe(400)
  }
  expect(f.options.store.issue).not.toHaveBeenCalled()
  expect(f.options.dispatch).not.toHaveBeenCalled()
})
it('rejects initialize without both response media types before session allocation', async () => {
  const f = fixture()
  const request = f.request('POST', f.init)
  request.headers.set('accept', 'application/json')
  expect((await handleNativeLifecycle(request, f.options)).status).toBe(406)
  expect(f.options.store.issue).not.toHaveBeenCalled()
})
it('rejects forged sessions and unsupported protocol versions without dispatch', async () => {
  const f = fixture()
  expect((await handleNativeLifecycle(f.request('POST', {}, 'forged'), f.options)).status).toBe(404)
  const initialized = await handleNativeLifecycle(f.request('POST', f.init), f.options)
  expect((await handleNativeLifecycle(f.request('POST', {}, initialized.headers.get('mcp-session-id')!, 'bad-version'), f.options)).status).toBe(400)
  expect(f.options.dispatch).not.toHaveBeenCalled()
})
it('returns 405 for GET without mcp-session-id and defaults omitted mcp-protocol-version to 2025-03-26', async () => {
  const f = fixture()
  const preInitGet = await handleNativeLifecycle(f.request('GET'), f.options)
  expect(preInitGet.status).toBe(405)
  expect(preInitGet.headers.get('allow')).toBe('POST, DELETE')

  const initialized = await handleNativeLifecycle(f.request('POST', f.init), f.options)
  const handle = initialized.headers.get('mcp-session-id')!
  const noVersionReq = new Request('https://example.test/api/native', {
    method: 'POST',
    headers: { authorization: `Bearer agt1_${'t'.repeat(43)}`, 'content-type': 'application/json', 'mcp-session-id': handle },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  })
  expect((await handleNativeLifecycle(noVersionReq, f.options)).status).toBe(200)
  expect(f.options.dispatch).toHaveBeenCalledOnce()
})
it('distinguishes 401 auth errors from 503 connector unavailable errors', async () => {
  const f = fixture()
  f.options.selectConnector.mockRejectedValueOnce(new NativeAuthError('expired token'))
  expect((await handleNativeLifecycle(f.request('POST', f.init), f.options)).status).toBe(401)

  f.options.selectConnector.mockRejectedValueOnce(new NativeConnectorUnavailableError('offline'))
  const offlineRes = await handleNativeLifecycle(f.request('POST', f.init), { ...f.options, phonePatienceMs: 0 })
  expect(offlineRes.status).toBe(503)
  expect(await offlineRes.json()).toMatchObject({ jsonrpc: '2.0', id: 0, error: { code: -32000 } })

  // Out of sight for a moment is not offline: the same request simply takes a little longer.
  f.options.selectConnector.mockRejectedValueOnce(new NativeConnectorUnavailableError('gone for a second'))
  expect((await handleNativeLifecycle(f.request('POST', f.init), { ...f.options, phonePatienceMs: 100 })).status).toBe(200)
})
