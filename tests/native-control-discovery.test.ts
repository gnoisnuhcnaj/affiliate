import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { agentPendingCookieName, agentLoginPath, AGENT_NATIVE_PENDING_COOKIE, AGENT_PENDING_COOKIE } from '@/lib/agent-auth/pending'
import { AGENT_CONTROL_SCOPE, AGENT_READ_SCOPE } from '@/lib/agent-auth/contract'
import { nativeControlAuthorizationServerMetadata, nativeControlProtectedResourceMetadata } from '@/lib/agent-mcp/native-control-metadata'
import { GET as nativeAsMetadata } from '@/app/.well-known/oauth-authorization-server/api/agent-mcp/native/route'
import { GET as nativeResourceMetadata } from '@/app/.well-known/oauth-protected-resource/api/agent-mcp/native/route'
import { GET as rootResourceMetadata } from '@/app/.well-known/oauth-protected-resource/route'
import { GET as readAsMetadata } from '@/app/.well-known/oauth-authorization-server/route'
import { GET as readResourceMetadata } from '@/app/.well-known/oauth-protected-resource/api/agent-mcp/route'

afterEach(() => vi.unstubAllEnvs())

const origin = 'https://example.test'
const configured = {
  AUTH_PROVIDER: 'supabase', AUTH_APP_ORIGIN: origin, AUTH_ORGANIZATION_ID: 'company',
  AUTH_APPLICATION_ID: 'affiliate', NATIVE_MCP_WORKSPACE_ID: 'native-workspace',
  NATIVE_MCP_HOST_PLATFORM: 'win32', NATIVE_MCP_HOST_CWD: 'C:\\native-private',
}
function configure(env: Record<string, string> = {}) {
  for (const [key, value] of Object.entries({ ...configured, NATIVE_MCP_CONTROL_ENABLED: 'true', ...env })) vi.stubEnv(key, value)
}

describe('native control OAuth discovery is path-scoped and standards-consistent', () => {
  it('advertises its own issuer, endpoints (including RFC 7591 DCR) and control-only scope with S256 PKCE', () => {
    configure()
    const metadata = nativeControlAuthorizationServerMetadata(origin)
    expect(metadata).toEqual({
      issuer: `${origin}/api/agent-mcp/native`,
      authorization_endpoint: `${origin}/api/agent-mcp/native/authorize`,
      token_endpoint: `${origin}/api/agent-mcp/native/token`,
      revocation_endpoint: `${origin}/api/agent-mcp/native/revoke`,
      registration_endpoint: `${origin}/api/agent-mcp/native/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['devices:control'],
      resource: `${origin}/api/agent-mcp/native`,
    })
  })

  it('names the control endpoint as its own resource and authorization server', () => {
    configure()
    expect(nativeControlProtectedResourceMetadata(origin)).toEqual({
      resource: `${origin}/api/agent-mcp/native`,
      authorization_servers: [`${origin}/api/agent-mcp/native`],
      scopes_supported: ['devices:control'],
      bearer_methods_supported: ['header'],
    })
  })

  it('serves the path-scoped documents only when native control is fully configured and returns 404 on root fallback when unconfigured', async () => {
    configure({ NATIVE_MCP_CONTROL_ENABLED: 'false' })
    expect((await nativeAsMetadata()).status).toBe(503)
    expect((await nativeResourceMetadata()).status).toBe(503)
    const rootDisabled = await rootResourceMetadata()
    expect(rootDisabled.status).toBe(404)
    expect(rootDisabled.headers.get('cache-control')).toBe('no-store')
    configure()
    const asDocument = await nativeAsMetadata()
    expect(asDocument.status).toBe(200)
    expect(asDocument.headers.get('cache-control')).toBe('no-store')
    expect((await asDocument.json())).toMatchObject({
      issuer: `${origin}/api/agent-mcp/native`,
      registration_endpoint: `${origin}/api/agent-mcp/native/register`,
    })
    const resourceDocument = await nativeResourceMetadata()
    expect(resourceDocument.status).toBe(200)
    expect((await resourceDocument.json()).resource).toBe(`${origin}/api/agent-mcp/native`)
    const rootEnabled = await rootResourceMetadata()
    expect(rootEnabled.status).toBe(200)
    expect(await rootEnabled.json()).toEqual(nativeControlProtectedResourceMetadata(origin))
  })

  it('keeps the read-only inventory metadata unchanged and separate', async () => {
    configure()
    vi.stubEnv('INTERNAL_INVENTORY_ENABLED', 'true')
    vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', 'native-workspace')
    const readAs = await readAsMetadata()
    expect(readAs.status).toBe(200)
    expect((await readAs.json()).scopes_supported).toEqual(['devices:read'])
    expect((await (await readResourceMetadata()).json())).toEqual({
      resource: `${origin}/api/agent-mcp`,
      authorization_servers: [origin],
      scopes_supported: ['devices:read'],
      bearer_methods_supported: ['header'],
    })
  })
})

describe('native pending handle and login return are scope-derived', () => {
  it('returns to the fixed native page directly, never a caller-supplied path', () => {
    expect(agentLoginPath(AGENT_CONTROL_SCOPE)).toBe('/agent-access/native')
    expect(agentLoginPath(AGENT_READ_SCOPE)).toBe('/agent-access')
    expect(agentLoginPath([AGENT_READ_SCOPE, AGENT_CONTROL_SCOPE])).toBe('/agent-access/native')
  })

  it('separates the native pending cookie from the read pending cookie', () => {
    expect(AGENT_NATIVE_PENDING_COOKIE).toBe('__Host-agent_native_oauth_pending')
    expect(agentPendingCookieName(AGENT_CONTROL_SCOPE)).toBe(AGENT_NATIVE_PENDING_COOKIE)
    expect(agentPendingCookieName(AGENT_READ_SCOPE)).toBe(AGENT_PENDING_COOKIE)
  })
})

describe('proxy exemptions cover well-known probes and exact native OAuth paths', () => {
  it('exempts /.well-known/* and /api/agent-mcp/native/register without opening sibling API paths', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    for (const path of [
      '/api/agent-mcp/native/revoke',
      '/api/agent-mcp/native/register',
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-authorization-server/api/agent-mcp/native',
      '/.well-known/oauth-protected-resource/api/agent-mcp/native',
      '/.well-known/openid-configuration',
    ]) expect((await proxy(new NextRequest(`https://app.example.test${path}`))).status).toBe(200)
    for (const path of [
      '/api/agent-mcp/native/revoke/extra',
      '/api/agent-mcp/native/revokex',
      '/api/agent-mcp/native/register/extra',
      '/api/agent-mcp/native/registerx',
    ]) {
      expect((await proxy(new NextRequest(`https://app.example.test${path}`))).status).toBe(401)
    }
    // Dashboard consent pages still redirect unauthenticated browsers to /login.
    expect((await proxy(new NextRequest('https://app.example.test/agent-access/native'))).status).toBe(307)
  })
})
