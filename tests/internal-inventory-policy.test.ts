import { afterEach, expect, it, vi } from 'vitest'
import { getInternalInventoryBinding, assertInternalInventoryWorkspace } from '@/lib/agent-auth/internal-inventory-policy'
import { agentReleaseGate, agentOAuthMetadata } from '@/lib/agent-auth/http'
import { parseAgentAuthorization } from '@/lib/agent-auth/contract'

afterEach(() => vi.unstubAllEnvs())
function configure() {
  vi.stubEnv('INTERNAL_INVENTORY_ENABLED', 'true')
  vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', 'office-workspace')
  vi.stubEnv('AUTH_PROVIDER', 'supabase')
  vi.stubEnv('AUTH_ORGANIZATION_ID', 'office-company')
  vi.stubEnv('AUTH_APPLICATION_ID', 'affiliate')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test')
}
it('requires explicit internal inventory configuration and the deployed Supabase identity scope', () => {
  expect(() => getInternalInventoryBinding()).toThrow()
  configure()
  expect(getInternalInventoryBinding()).toEqual({ workspaceId: 'office-workspace', organizationId: 'office-company', applicationId: 'affiliate', origin: 'https://example.test' })
  vi.stubEnv('AUTH_PROVIDER', 'legacy')
  expect(() => getInternalInventoryBinding()).toThrow()
})
it('fails closed for incomplete or ambiguous server binding and noncanonical origin', () => {
  configure()
  for (const name of ['INTERNAL_INVENTORY_WORKSPACE_ID', 'AUTH_ORGANIZATION_ID', 'AUTH_APPLICATION_ID', 'AUTH_APP_ORIGIN']) {
    const prior = process.env[name]
    vi.stubEnv(name, '')
    expect(() => getInternalInventoryBinding()).toThrow()
    vi.stubEnv(name, prior)
  }
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test/path')
  expect(() => getInternalInventoryBinding()).toThrow()
})
it('allows only the configured workspace and never opens the customer release gate', () => {
  configure()
  const binding = getInternalInventoryBinding()
  expect(() => assertInternalInventoryWorkspace(binding, 'other-workspace')).toThrow()
  expect(() => assertInternalInventoryWorkspace(binding, binding.workspaceId)).not.toThrow()
  expect(agentReleaseGate()?.status).toBe(503)
  expect(agentOAuthMetadata(binding.origin).scopes_supported).toEqual(['devices:read'])
  expect(() => parseAgentAuthorization({ response_type: 'code', client_id: 'client', redirect_uri: 'http://127.0.0.1/callback', resource: `${binding.origin}/api/agent-mcp`, scope: 'devices:control', state: 's', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' }, binding.origin)).toThrow(/scope/)
})
