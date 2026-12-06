import { expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import {
  AGENT_CONTROL_DEFAULT_TTL_MS,
  AGENT_CONTROL_SCOPE,
  AGENT_CONTROL_TTL_MS,
  AGENT_NEVER_EXPIRES_AT,
  AGENT_READ_SCOPE,
  AGENT_SESSION_DURATIONS,
  agentAllowedResources,
  agentControlResource,
  agentResource,
  agentResourceForScope,
  isNeverExpiringAgentTimestamp,
  isValidAgentDelegationExpiry,
  parseAgentAuthorization,
  resolveAgentDurationExpiresAt,
  validateAgentRedirect,
  verifyAgentPkce,
} from '@/lib/agent-auth/contract'

const verifier = 'synthetic-verifier-'.repeat(4)
const challenge = createHash('sha256').update(verifier).digest('base64url')
it('binds authorization to the canonical resource and M1 read-only scope', () => {
  const resource = agentResource('https://example.test')
  expect(resource).toBe('https://example.test/api/agent-mcp')
  const input = { response_type: 'code', client_id: 'synthetic-client', redirect_uri: 'http://127.0.0.1:54321/callback', resource, scope: 'devices:read', state: 'synthetic-state', code_challenge: challenge, code_challenge_method: 'S256' }
  expect(parseAgentAuthorization(input, 'https://example.test')).toMatchObject({ resource, scope: 'devices:read' })
  // Optional resource and scope default to the single canonical audience and allowed scope.
  expect(parseAgentAuthorization({ ...input, resource: undefined, scope: undefined }, 'https://example.test')).toMatchObject({ resource, scope: 'devices:read' })
  expect(parseAgentAuthorization({ ...input, scope: 'devices:read offline_access' }, 'https://example.test')).toMatchObject({ resource, scope: 'devices:read' })
  for (const override of [{ resource: 'https://other.test/api/agent-mcp' }, { scope: 'devices:control' }, { scope: 'devices:read evidence:read' }, { code_challenge_method: 'plain' }, { response_type: 'token' }, { tenantId: 'other' }]) expect(() => parseAgentAuthorization({ ...input, ...override }, 'https://example.test')).toThrow()
  for (const origin of ['http://example.test', 'https://user:secret@example.test', 'https://example.test/path', 'https://example.test?x=1']) expect(() => agentResource(origin)).toThrow()
})
it('gives native control its own audience and 90d bounded max / 30d default TTL plus explicit never-expiring sentinel without widening the read resource', () => {
  expect(AGENT_CONTROL_TTL_MS).toBe(90 * 24 * 60 * 60_000)
  expect(AGENT_CONTROL_DEFAULT_TTL_MS).toBe(30 * 24 * 60 * 60_000)
  expect(AGENT_SESSION_DURATIONS.map(option => option.value)).toEqual(['24h', '7d', '14d', '30d', '90d', 'never'])
  const baseNow = Date.UTC(2026, 11, 6, 5, 0, 0)
  expect(resolveAgentDurationExpiresAt('24h', baseNow)).toBe(new Date(baseNow + 24 * 60 * 60_000).toISOString())
  expect(resolveAgentDurationExpiresAt('7d', baseNow)).toBe(new Date(baseNow + 7 * 24 * 60 * 60_000).toISOString())
  expect(resolveAgentDurationExpiresAt('14d', baseNow)).toBe(new Date(baseNow + 14 * 24 * 60 * 60_000).toISOString())
  expect(resolveAgentDurationExpiresAt('30d', baseNow)).toBe(new Date(baseNow + 30 * 24 * 60 * 60_000).toISOString())
  expect(resolveAgentDurationExpiresAt('90d', baseNow)).toBe(new Date(baseNow + 90 * 24 * 60 * 60_000).toISOString())
  expect(resolveAgentDurationExpiresAt('never', baseNow)).toBe(AGENT_NEVER_EXPIRES_AT)
  expect(isNeverExpiringAgentTimestamp(AGENT_NEVER_EXPIRES_AT)).toBe(true)
  expect(isNeverExpiringAgentTimestamp(new Date(baseNow + 90 * 24 * 60 * 60_000).toISOString())).toBe(false)
  expect(isValidAgentDelegationExpiry(AGENT_NEVER_EXPIRES_AT, baseNow, AGENT_CONTROL_TTL_MS)).toBe(true)
  expect(isValidAgentDelegationExpiry(new Date(baseNow + AGENT_CONTROL_TTL_MS).toISOString(), baseNow, AGENT_CONTROL_TTL_MS)).toBe(true)
  expect(isValidAgentDelegationExpiry(new Date(baseNow + AGENT_CONTROL_TTL_MS + 1000).toISOString(), baseNow, AGENT_CONTROL_TTL_MS)).toBe(false)
  expect(isValidAgentDelegationExpiry('2050-01-01T00:00:00.000Z', baseNow, AGENT_CONTROL_TTL_MS)).toBe(false)
  expect(isValidAgentDelegationExpiry(new Date(baseNow).toISOString(), baseNow, AGENT_CONTROL_TTL_MS)).toBe(false)
  expect(agentControlResource('https://example.test')).toBe('https://example.test/api/agent-mcp/native')
  expect(agentResourceForScope('https://example.test', AGENT_READ_SCOPE)).toBe('https://example.test/api/agent-mcp')
  expect(agentResourceForScope('https://example.test', AGENT_CONTROL_SCOPE)).toBe('https://example.test/api/agent-mcp/native')
  expect(agentAllowedResources('https://example.test', AGENT_READ_SCOPE)).toEqual(['https://example.test/api/agent-mcp'])
  expect(agentAllowedResources('https://example.test', AGENT_CONTROL_SCOPE)).toEqual(['https://example.test/api/agent-mcp/native'])
  const control = { response_type: 'code', client_id: 'synthetic-client', redirect_uri: 'http://127.0.0.1:54321/callback', resource: 'https://example.test/api/agent-mcp/native', scope: 'devices:control', state: 'synthetic-state', code_challenge: challenge, code_challenge_method: 'S256' }
  expect(parseAgentAuthorization(control, 'https://example.test', AGENT_CONTROL_SCOPE)).toMatchObject({ resource: control.resource, scope: 'devices:control' })
  expect(parseAgentAuthorization({ ...control, resource: undefined, scope: 'devices:control offline_access' }, 'https://example.test', AGENT_CONTROL_SCOPE)).toMatchObject({ resource: control.resource, scope: 'devices:control' })
  expect(parseAgentAuthorization({ ...control, resource: undefined, scope: undefined }, 'https://example.test', AGENT_CONTROL_SCOPE)).toMatchObject({ resource: control.resource, scope: 'devices:control' })
  expect(() => parseAgentAuthorization({ ...control, resource: agentResource('https://example.test') }, 'https://example.test', [AGENT_READ_SCOPE, AGENT_CONTROL_SCOPE])).toThrow()
  expect(() => parseAgentAuthorization({ ...control, scope: AGENT_READ_SCOPE }, 'https://example.test', [AGENT_READ_SCOPE, AGENT_CONTROL_SCOPE])).toThrow()
  // Neither audience may be borrowed by the other scope: no cross-scope token confusion.
  expect(() => parseAgentAuthorization(control, 'https://example.test')).toThrow()
  expect(() => parseAgentAuthorization({ ...control, resource: agentResource('https://example.test') }, 'https://example.test', AGENT_CONTROL_SCOPE)).toThrow()
  expect(() => parseAgentAuthorization({ ...control, scope: AGENT_READ_SCOPE }, 'https://example.test', AGENT_CONTROL_SCOPE)).toThrow()
})
it('requires exact redirect matching except port-agnostic loopback hosts (RFC 8252 §7.3)', () => {
  expect(validateAgentRedirect('https://client.test/callback', ['https://client.test/callback'])).toBe('https://client.test/callback')
  expect(validateAgentRedirect('http://127.0.0.1:54321/callback', ['http://127.0.0.1/callback'])).toBe('http://127.0.0.1:54321/callback')
  expect(validateAgentRedirect('http://[::1]:54321/callback', ['http://[::1]/callback'])).toBe('http://[::1]:54321/callback')
  const localhost = 'http://localhost:43781/callback'
  expect(validateAgentRedirect(localhost, [localhost])).toBe(localhost)
  expect(validateAgentRedirect('http://localhost:43782/callback', [localhost])).toBe('http://localhost:43782/callback')
  expect(validateAgentRedirect('http://localhost/callback', [localhost])).toBe('http://localhost/callback')
  for (const uri of ['http://localhost:43781/other', 'http://localhost:43781/callback?extra=1', 'http://localhost.:43781/callback']) expect(() => validateAgentRedirect(uri, [localhost])).toThrow()
  for (const uri of ['https://client.test/callback/other', 'https://client.test/callback?next=evil', 'http://localhost:54321/callback', 'http://127.0.0.2:54321/callback', 'http://127.0.0.1:54321/other', 'https://client.test/callback#fragment', 'https://user:password@client.test/callback']) expect(() => validateAgentRedirect(uri, ['https://client.test/callback', 'http://127.0.0.1/callback'])).toThrow()
})
it('validates PKCE verifier grammar and S256 without accepting a plain challenge', () => {
  expect(verifyAgentPkce(verifier, challenge)).toBe(true)
  expect(verifyAgentPkce(verifier + 'x', challenge)).toBe(false)
  expect(verifyAgentPkce('short', challenge)).toBe(false)
  expect(verifyAgentPkce('!'.repeat(50), challenge)).toBe(false)
  expect(verifyAgentPkce(verifier, verifier)).toBe(false)
})
