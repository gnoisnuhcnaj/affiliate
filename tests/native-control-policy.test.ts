import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { getNativeControlBinding, getNativeControlDatabaseUrls, nativeControlConfigured } from '@/lib/agent-mcp/native-control-policy'
import { nativeControlProtectedResourceMetadata, withNativeControlMetadata } from '@/lib/agent-mcp/native-control-metadata'
import { delegatedSessionOwnership } from '@/lib/agent-mcp/native-control-consent'
import { nativeCatalogDigest } from '@/connector/protocol/native-mobile-session'

afterEach(() => vi.unstubAllEnvs())

const urls = {
  NATIVE_MCP_USER_DATABASE_URL: 'postgresql://native_user@db.invalid/app',
  NATIVE_MCP_MACHINE_DATABASE_URL: 'postgresql://native_machine@db.invalid/app',
  NATIVE_MCP_AUTHORITY_DATABASE_URL: 'postgresql://native_authority@db.invalid/app',
}
function configure(overrides: Record<string, string> = {}) {
  vi.stubEnv('AUTH_PROVIDER', 'supabase')
  vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test')
  vi.stubEnv('AUTH_ORGANIZATION_ID', 'company')
  vi.stubEnv('AUTH_APPLICATION_ID', 'affiliate')
  vi.stubEnv('NATIVE_MCP_WORKSPACE_ID', 'native-workspace')
  vi.stubEnv('NATIVE_MCP_HOST_PLATFORM', 'win32')
  vi.stubEnv('NATIVE_MCP_HOST_CWD', 'C:\\native-private')
  for (const [key, value] of Object.entries({ ...urls, ...overrides })) vi.stubEnv(key, value)
}

describe('native control configuration is opt-in and fail-closed', () => {
  it('stays disabled by default and rejects a partial configuration', () => {
    vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'false')
    expect(nativeControlConfigured()).toBe(false)
    expect(() => getNativeControlBinding()).toThrow(/not configured/)
    expect(() => getNativeControlDatabaseUrls()).toThrow(/NATIVE_MCP_USER_DATABASE_URL/)
  })

  it('requires Supabase Auth, a canonical origin and an absolute server working directory', () => {
    configure()
    vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'true')
    expect(getNativeControlBinding()).toMatchObject({ workspaceId: 'native-workspace', platform: 'win32', cwd: 'C:\\native-private', origin: 'https://example.test' })
    for (const [key, value, pattern] of [
      ['AUTH_PROVIDER', 'legacy', /Supabase/],
      ['AUTH_APP_ORIGIN', 'https://example.test/app', /Canonical/],
      ['NATIVE_MCP_HOST_CWD', 'relative/dir', /Absolute/],
      ['NATIVE_MCP_HOST_PLATFORM', 'linux', /Invalid|invalid/],
    ] as const) {
      configure({ [key]: value })
      expect(() => getNativeControlBinding()).toThrow(pattern)
    }
  })

  it('never falls back to inventory/owner database logins and requires three distinct pools', () => {
    configure()
    expect(getNativeControlDatabaseUrls()).toEqual({ user: urls.NATIVE_MCP_USER_DATABASE_URL, machine: urls.NATIVE_MCP_MACHINE_DATABASE_URL, authority: urls.NATIVE_MCP_AUTHORITY_DATABASE_URL })
    configure({ NATIVE_MCP_AUTHORITY_DATABASE_URL: urls.NATIVE_MCP_USER_DATABASE_URL })
    expect(() => getNativeControlDatabaseUrls()).toThrow(/three distinct/)
    configure({ NATIVE_MCP_MACHINE_DATABASE_URL: 'postgres://native_user@db.invalid:5432/app?application_name=machine' })
    expect(() => getNativeControlDatabaseUrls()).toThrow(/three distinct/)
    configure({ NATIVE_MCP_MACHINE_DATABASE_URL: 'postgresql://inventory@db.invalid/app' })
    vi.stubEnv('AGENT_RUNTIME_DATABASE_URL', 'postgresql://inventory@db.invalid/app')
    expect(() => getNativeControlDatabaseUrls()).toThrow(/may not reuse AGENT_RUNTIME_DATABASE_URL/)
    configure({ NATIVE_MCP_USER_DATABASE_URL: 'postgresql://owner@db.invalid/app' })
    vi.stubEnv('DATABASE_URL', 'postgresql://owner@db.invalid/app')
    expect(() => getNativeControlDatabaseUrls()).toThrow(/may not reuse DATABASE_URL/)
  })

  it('advertises only the control scope while the read-only metadata stays unchanged', () => {
    configure()
    vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'false')
    expect(withNativeControlMetadata(origin => ({ origin })).status).toBe(503)
    vi.stubEnv('NATIVE_MCP_CONTROL_ENABLED', 'true')
    expect(withNativeControlMetadata(origin => ({ origin })).status).toBe(200)
    expect(nativeControlProtectedResourceMetadata('https://example.test')).toEqual({
      resource: 'https://example.test/api/agent-mcp/native',
      authorization_servers: ['https://example.test/api/agent-mcp/native'],
      scopes_supported: ['devices:control'],
      bearer_methods_supported: ['header'],
    })
  })
})

describe('delegated session ownership', () => {
  const tools = [{ name: 'mobile_type_keys', inputSchema: { type: 'object' as const, properties: {} } }]
  const session = { workspaceId: 'native-workspace', bridgeId: 'bridge-a', generation: 1, sessionId: 'connector-a', catalogDigest: nativeCatalogDigest(tools), expiresAt: new Date(Date.now() + 60_000).toISOString() }
  it('authorizes delegated devices, filtered host inventory, recording, cloud and sandboxed workspace files while denying extensions', () => {
    const ownership = delegatedSessionOwnership({ session, serials: ['SERIAL-A', 'SERIAL-A'], platform: 'win32', cwd: 'C:\\native-private' })
    expect(ownership).toEqual({
      ...session, devices: ['SERIAL-A'],
      hostInventory: true, cloudAccount: true, cloudAllocation: true,
      cloudDevices: [], recordingDevices: ['SERIAL-A'], extensions: [], files: [],
      allowWorkspaceFiles: true,
      cwd: 'C:\\native-private', platform: 'win32',
    })
    expect(() => delegatedSessionOwnership({ session, serials: [], platform: 'win32', cwd: 'C:\\native-private' })).toThrow(/delegated device/)
  })
})

describe('proxy exemptions are exact native-control paths only', () => {
  it('opens the control transport/OAuth/DCR endpoints and well-known probes, not sibling API paths', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    for (const path of [
      '/api/internal-native', '/api/agent-mcp/native', '/api/agent-mcp/native/authorize', '/api/agent-mcp/native/token', '/api/agent-mcp/native/revoke', '/api/agent-mcp/native/register',
      '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/agent-mcp/native', '/.well-known/oauth-authorization-server/api/agent-mcp/native', '/api/agent-mcp',
    ]) expect((await proxy(new NextRequest(`https://app.example.test${path}`))).status).toBe(200)
    for (const path of [
      '/api/agent-mcp/native/other', '/api/agent-mcp/native/operations', '/api/agent-mcp/native/auth/native-workspace',
      '/api/agent-mcp/nativex', '/api/agent-mcp/native/token/extra', '/api/agent-mcp/native/register/extra', '/api/internal-native/extra', '/api/internal-nativex',
    ]) {
      const response = await proxy(new NextRequest(`https://app.example.test${path}`))
      expect(response.status).toBe(401)
    }
  })
})
