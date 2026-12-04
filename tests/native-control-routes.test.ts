import { afterEach, expect, it, vi } from 'vitest'
const pool = vi.hoisted(() => vi.fn(() => { throw new Error('Database must not be opened') }))
vi.mock('pg', () => ({ Pool: pool }))
vi.mock('@/db', () => ({ getDbOrThrow: vi.fn(() => { throw new Error('Application database must not be opened') }) }))
import { POST as nativeMcp, GET as nativeMcpGet, DELETE as nativeMcpDelete } from '@/app/api/agent-mcp/native/route'
import { POST as nativeMachine } from '@/app/api/internal-native/route'
import { POST as nativeToken } from '@/app/api/agent-mcp/native/token/route'
import { GET as nativeAuthorize } from '@/app/api/agent-mcp/native/authorize/route'
import { POST as nativeRegister, GET as nativeRegisterGet } from '@/app/api/agent-mcp/native/register/route'
import { GET as nativeConsent } from '@/app/api/agent-mcp/native/auth/[workspaceId]/route'
import { GET as nativeMetadata } from '@/app/.well-known/oauth-protected-resource/api/agent-mcp/native/route'
import { GET as rootMetadata } from '@/app/.well-known/oauth-protected-resource/route'
import { GET as nativeAsMetadata } from '@/app/.well-known/oauth-authorization-server/api/agent-mcp/native/route'
import { POST as nativeRevoke } from '@/app/api/agent-mcp/native/revoke/route'

afterEach(() => vi.unstubAllEnvs())

const configured = {
  AUTH_PROVIDER: 'supabase', AUTH_APP_ORIGIN: 'https://example.test', AUTH_ORGANIZATION_ID: 'company',
  AUTH_APPLICATION_ID: 'affiliate', NATIVE_MCP_WORKSPACE_ID: 'native-workspace',
  NATIVE_MCP_HOST_PLATFORM: 'win32', NATIVE_MCP_HOST_CWD: 'C:\\native-private',
  NATIVE_MCP_USER_DATABASE_URL: 'postgresql://native_user@db.invalid/app',
  NATIVE_MCP_MACHINE_DATABASE_URL: 'postgresql://native_machine@db.invalid/app',
  NATIVE_MCP_AUTHORITY_DATABASE_URL: 'postgresql://native_authority@db.invalid/app',
}

function stub(env: Record<string, string>) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
}

it('serves every native control entrypoint as unavailable while the feature is disabled', async () => {
  vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'false')
  stub(configured)
  const request = new Request('https://example.test/api/agent-mcp/native', { method: 'POST' })
  const responses = await Promise.all([
    nativeMcp(request), nativeMcpGet(request), nativeMcpDelete(request), nativeMachine(request),
    nativeToken(request), nativeAuthorize(request), nativeRegister(request),
    nativeConsent(request, { params: Promise.resolve({ workspaceId: 'native-workspace' }) }),
    await nativeMetadata(), await nativeAsMetadata(), nativeRevoke(request),
  ])
  for (const response of responses) {
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toContain('no-store')
  }
  expect((await nativeRegisterGet()).status).toBe(405)
  // Root protected-resource fallback returns 404 (never 503) when unconfigured so SDK discovery can fall back cleanly.
  const root = await rootMetadata()
  expect(root.status).toBe(404)
  expect(root.headers.get('cache-control')).toContain('no-store')
  expect(pool).not.toHaveBeenCalled()
})

it('fails closed on a partial configuration without opening any pool', async () => {
  vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'true')
  stub({ ...configured, NATIVE_MCP_AUTHORITY_DATABASE_URL: '' })
  const responses = await Promise.all([
    nativeMcp(new Request('https://example.test/api/agent-mcp/native', { method: 'POST' })),
    nativeToken(new Request('https://example.test/api/agent-mcp/native/token', { method: 'POST' })),
    nativeRegister(new Request('https://example.test/api/agent-mcp/native/register', { method: 'POST' })),
  ])
  for (const response of responses) expect(response.status).toBe(503)
  expect(pool).not.toHaveBeenCalled()
  // Metadata is a pure binding check, so it does not depend on the three database URLs.
  expect((await nativeMetadata()).status).toBe(200)
  expect((await rootMetadata()).status).toBe(200)
  vi.stubEnv('NATIVE_MCP_WORKSPACE_ID', '')
  expect((await nativeMetadata()).status).toBe(503)
  expect((await rootMetadata()).status).toBe(404)
})

it('refuses an enabled native deployment that reuses the inventory runtime login', async () => {
  vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'true')
  stub({ ...configured, NATIVE_MCP_USER_DATABASE_URL: 'postgresql://inventory@db.invalid/app' })
  vi.stubEnv('AGENT_RUNTIME_DATABASE_URL', 'postgresql://inventory@db.invalid/app')
  expect((await nativeMcp(new Request('https://example.test/api/agent-mcp/native', { method: 'POST' }))).status).toBe(503)
  expect(pool).not.toHaveBeenCalled()
})
