import { expect, it, vi } from 'vitest'
import { NativeConnectorUnavailableError } from '@/lib/agent-mcp/native-client-sessions'
import { handleNativeUserRequest } from '@/lib/agent-mcp/native-user-http'
import type { DbConnection } from '@/db'

function fixture() {
  // Early HTTP rejections must never use this deliberately invalid database object.
  const db = {} as DbConnection
  const resolveSession = vi.fn(async () => null)
  return { db, origin: 'https://example.test', resolveSession, capabilities: vi.fn(async () => {}) }
}
it('rejects missing credentials and forged origin/host before resolving a connector or reading the database', async () => {
  const options = fixture()
  for (const [headers, status] of [
    [{}, 401],
    [{ authorization: 'Bearer invalid' }, 401],
    [{ origin: 'https://other.test' }, 403],
    [{ host: 'other.test' }, 403],
  ] as const) {
    const response = await handleNativeUserRequest(new Request('https://example.test/api/native', { method: 'POST', headers, body: '{}' }), options)
    expect(response.status).toBe(status)
  }
  expect(options.resolveSession).not.toHaveBeenCalled()
})
it('fails closed on invalid canonical origins without touching credential storage', async () => {
  for (const origin of ['not-a-url', 'http://example.test', 'https://user:password@example.test', 'https://example.test/path']) {
    const options = fixture()
    expect((await handleNativeUserRequest(new Request('https://example.test/api/native', { method: 'POST', body: '{}' }), { ...options, origin })).status).toBe(403)
    expect(options.resolveSession).not.toHaveBeenCalled()
  }
})
it('does not accept a caller-provided MCP session header without verified server ownership', async () => {
  const options = fixture()
  const request = new Request('https://example.test/api/native', { method: 'POST', headers: { authorization: `Bearer agt1_${'a'.repeat(43)}`, 'mcp-session-id': 'attacker-selected' }, body: '{}' })
  expect((await handleNativeUserRequest(request, options)).status).toBe(401)
  expect(options.resolveSession).toHaveBeenCalledOnce()
  expect(options.capabilities).not.toHaveBeenCalled()
})
it('fails closed if server-side session resolution is unavailable', async () => {
  const options = fixture()
  options.resolveSession.mockRejectedValueOnce(new Error('Private session details'))
  const response = await handleNativeUserRequest(new Request('https://example.test/api/native', { method: 'POST', headers: { authorization: `Bearer agt1_${'a'.repeat(43)}` }, body: '{}' }), options)
  expect(response.status).toBe(401)
  expect(await response.text()).not.toContain('Private session details')
})
it('returns 503 JSON-RPC error instead of 401 when the connector is offline', async () => {
  const options = fixture()
  options.resolveSession.mockRejectedValueOnce(new NativeConnectorUnavailableError('Connector offline'))
  const response = await handleNativeUserRequest(new Request('https://example.test/api/native', {
    method: 'POST',
    headers: { authorization: `Bearer agt1_${'a'.repeat(43)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 42, method: 'tools/list' }),
  }), options)
  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ jsonrpc: '2.0', id: 42, error: { code: -32000 } })
})
