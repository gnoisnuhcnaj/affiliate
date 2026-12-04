import { afterEach, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  roles: ['native_user', 'native_machine', 'native_authority'],
  options: [] as Array<Record<string, unknown>>,
}))
vi.mock('pg', () => ({ Pool: class {
  index: number
  constructor(options: Record<string, unknown>) { this.index = fixture.options.push(options) - 1 }
} }))
vi.mock('drizzle-orm/node-postgres', () => ({
  drizzle: (pool: { index: number }) => ({
    execute: async () => ({ rows: [{ role_name: fixture.roles[pool.index] }] }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ active: true, organizationId: 'company', applicationId: 'affiliate' }] }) }) }),
  }),
}))

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); fixture.options = []; fixture.roles = ['native_user', 'native_machine', 'native_authority'] })

function configure() {
  const env = {
    NATIVE_MCP_CONTROL_ENABLED: 'true', AUTH_PROVIDER: 'supabase', AUTH_APP_ORIGIN: 'https://example.test',
    AUTH_ORGANIZATION_ID: 'company', AUTH_APPLICATION_ID: 'affiliate', NATIVE_MCP_WORKSPACE_ID: 'office',
    INTERNAL_INVENTORY_ENABLED: 'false', NATIVE_MCP_HOST_PLATFORM: 'win32', NATIVE_MCP_HOST_CWD: 'C:\\native-private',
    NATIVE_MCP_USER_DATABASE_URL: 'postgresql://user@db.invalid/app', NATIVE_MCP_MACHINE_DATABASE_URL: 'postgresql://machine@db.invalid/app',
    NATIVE_MCP_AUTHORITY_DATABASE_URL: 'postgresql://authority@db.invalid/app', DATABASE_URL: '', AGENT_RUNTIME_DATABASE_URL: '',
  }
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
}

it('requests a read-only authority connection and keeps the user/machine connections distinct', async () => {
  configure()
  const { getNativeControlRuntime } = await import('@/lib/agent-mcp/native-control-runtime')
  const runtime = await getNativeControlRuntime()
  expect(new Set([runtime.user, runtime.machine, runtime.authority]).size).toBe(3)
  expect(fixture.options[2]).toMatchObject({ options: '-c default_transaction_read_only=on' })
  expect(fixture.options[0]).not.toHaveProperty('options')
  expect(fixture.options[1]).not.toHaveProperty('options')
})

it('rejects distinct URL aliases that resolve to the same effective database role', async () => {
  configure()
  fixture.roles = ['same_login', 'same_login', 'native_authority']
  const { withNativeControlRoute } = await import('@/lib/agent-mcp/native-control-runtime')
  const run = vi.fn(async () => Response.json({ ok: true }))
  expect((await withNativeControlRoute(run)).status).toBe(503)
  expect(run).not.toHaveBeenCalled()
})
