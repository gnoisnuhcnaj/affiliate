import { afterEach, expect, it, vi } from 'vitest'
import { readAgentOAuthForm, agentOAuthMetadata, agentProtectedResourceMetadata } from '@/lib/agent-auth/http'
import { POST as mcp } from '@/app/api/agent-mcp/route'
import { POST as token } from '@/app/api/agent-auth/token/route'
import { GET as metadata } from '@/app/.well-known/oauth-authorization-server/route'
import { GET as resourceMetadata } from '@/app/.well-known/oauth-protected-resource/api/agent-mcp/route'
import { GET as authorize } from '@/app/api/agent-auth/authorize/route'
import { POST as revoke } from '@/app/api/agent-auth/revoke/route'
import { GET as workspaceAccess } from '@/app/api/workspaces/[workspaceId]/agent-access/route'
import { GET as inventoryConnections, POST as inventoryConnectionMutation } from '@/app/api/internal-inventory/connections/route'
const pool = vi.hoisted(() => vi.fn(() => { throw new Error('Database must not be opened') }))
vi.mock('pg', () => ({ Pool: pool }))
vi.mock('@/db', () => ({ getDbOrThrow: vi.fn(() => { throw new Error('Database must not be opened') }) }))
afterEach(() => vi.unstubAllEnvs())
it('keeps public entrypoints closed even when runtime configuration is supplied', async () => {
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test')
  vi.stubEnv('AGENT_RUNTIME_DATABASE_URL', 'postgresql://runtime@db.invalid/disposable')
  const request = new Request('https://example.test')
  const responses = await Promise.all([
    mcp(request), token(request), revoke(request), metadata(), resourceMetadata(), authorize(request),
    inventoryConnections(request), inventoryConnectionMutation(request),
    workspaceAccess(request, { params: Promise.resolve({ workspaceId: 'synthetic' }) }),
  ])
  for (const response of responses) {
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toContain('no-store')
  }
  expect(pool).not.toHaveBeenCalled()
})
it('rejects duplicate fields, wrong content type and oversized OAuth forms', async () => {
  const form = (body: string, type = 'application/x-www-form-urlencoded') => new Request('https://example.test/token', { method: 'POST', headers: { 'Content-Type': type }, body })
  expect(await readAgentOAuthForm(form('client_id=synthetic&grant_type=authorization_code'))).toEqual({ client_id: 'synthetic', grant_type: 'authorization_code' })
  await expect(readAgentOAuthForm(form('client_id=a&client_id=b'))).rejects.toThrow()
  await expect(readAgentOAuthForm(form('{}', 'application/json'))).rejects.toThrow()
  await expect(readAgentOAuthForm(form('x='+ 'a'.repeat(8192)))).rejects.toThrow()
})
it('advertises only implemented read scope and no unsupported registration endpoint', () => {
  const metadata = agentOAuthMetadata('https://example.test')
  expect(metadata.scopes_supported).toEqual(['devices:read'])
  expect(metadata.code_challenge_methods_supported).toEqual(['S256'])
  expect(metadata).not.toHaveProperty('registration_endpoint')
  expect(agentProtectedResourceMetadata('https://example.test')).toEqual({ resource: 'https://example.test/api/agent-mcp', authorization_servers: ['https://example.test'], scopes_supported: ['devices:read'], bearer_methods_supported: ['header'] })
})
