import { expect, it } from 'vitest'
import { parseAgentAuthorizationRequest } from '@/lib/agent-auth/authorize'
import { AGENT_CONTROL_SCOPE } from '@/lib/agent-auth/contract'

it('decodes a bounded read-only authorization request and rejects duplicate or caller identity fields', () => {
  const fields = { response_type: 'code', client_id: 'synthetic', redirect_uri: 'http://127.0.0.1:54321/callback', resource: 'https://example.test/api/agent-mcp', scope: 'devices:read', state: 'synthetic-state', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' }
  const params = new URLSearchParams(fields)
  expect(parseAgentAuthorizationRequest(new Request(`https://example.test/authorize?${params}`), 'https://example.test').client_id).toBe('synthetic')
  expect(() => parseAgentAuthorizationRequest(new Request(`https://example.test/authorize?${params}&__proto__=unexpected`), 'https://example.test')).toThrow()
  expect(() => parseAgentAuthorizationRequest(new Request(`https://example.test/authorize?${'a'.repeat(12_289)}`), 'https://example.test')).toThrow(/too large/)
  params.append('client_id', 'other')
  expect(() => parseAgentAuthorizationRequest(new Request(`https://example.test/authorize?${params}`), 'https://example.test')).toThrow()
  params.delete('client_id'); params.set('client_id', 'synthetic'); params.set('principal', 'other')
  expect(() => parseAgentAuthorizationRequest(new Request(`https://example.test/authorize?${params}`), 'https://example.test')).toThrow()
})

it('accepts omitted resource, offline_access scope, and standard optional OIDC params for MCP clients', () => {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: 'synthetic',
    redirect_uri: 'http://localhost:61111/callback',
    scope: 'devices:control offline_access',
    state: 'synthetic-state',
    code_challenge: 'a'.repeat(43),
    code_challenge_method: 'S256',
    prompt: 'consent',
    login_hint: 'operator@example.test',
    max_age: '3600',
  })
  const parsed = parseAgentAuthorizationRequest(new Request(`https://example.test/api/agent-mcp/native/authorize?${params}`), 'https://example.test', AGENT_CONTROL_SCOPE)
  expect(parsed).toMatchObject({
    client_id: 'synthetic',
    redirect_uri: 'http://localhost:61111/callback',
    resource: 'https://example.test/api/agent-mcp/native',
    scope: 'devices:control',
  })
  params.append('prompt', 'login')
  expect(() => parseAgentAuthorizationRequest(new Request(`https://example.test/api/agent-mcp/native/authorize?${params}`), 'https://example.test', AGENT_CONTROL_SCOPE)).toThrow(/Duplicate/)
})
