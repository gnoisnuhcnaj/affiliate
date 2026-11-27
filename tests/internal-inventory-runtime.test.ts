import { afterEach, expect, it, vi } from 'vitest'
const database = vi.hoisted(() => ({ execute: vi.fn(), select: vi.fn() }))
const pool = vi.hoisted(() => vi.fn())
vi.mock('pg', () => ({ Pool: pool }))
vi.mock('drizzle-orm/node-postgres', () => ({ drizzle: () => database }))
import { withInternalInventoryRoute, withInternalInventoryMetadata } from '@/lib/agent-auth/internal-inventory-runtime'
import { withInternalInventoryMachine } from '@/lib/agent-auth/internal-inventory-machine'
import { agentReleaseGate } from '@/lib/agent-auth/http'
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })
function configure() {
  vi.stubEnv('INTERNAL_INVENTORY_ENABLED', 'true'); vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', 'office')
  vi.stubEnv('AUTH_PROVIDER', 'supabase'); vi.stubEnv('AUTH_ORGANIZATION_ID', 'company')
  vi.stubEnv('AUTH_APPLICATION_ID', 'affiliate'); vi.stubEnv('AUTH_APP_ORIGIN', 'https://example.test')
  vi.stubEnv('AGENT_RUNTIME_DATABASE_URL', 'postgresql://restricted@db.invalid/app')
}
it('does not allocate agent or machine pools when internal connection release is disabled', async () => {
  vi.stubEnv('INTERNAL_INVENTORY_ENABLED', 'false')
  const run = vi.fn()
  expect((await withInternalInventoryRoute(run)).status).toBe(503)
  expect((await withInternalInventoryMachine(new Request('https://example.test/api/internal-inventory/bridge', { method: 'POST' }))).status).toBe(503)
  expect(pool).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled()
})
it('validates restricted role and real workspace binding before entering the read-only route', async () => {
  configure()
  database.execute.mockResolvedValueOnce([{ ok: 1 }])
  const limit = vi.fn(async () => [{ organizationId: 'company', applicationId: 'affiliate', active: true }])
  database.select.mockReturnValue({ from: () => ({ where: () => ({ limit }) }) })
  const run = vi.fn(async () => Response.json({ ok: true }))
  expect((await withInternalInventoryRoute(run)).status).toBe(200)
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ origin: 'https://example.test', binding: expect.objectContaining({ workspaceId: 'office' }) }))
  expect(agentReleaseGate()?.status).toBe(503)
  database.execute.mockResolvedValueOnce([])
  expect((await withInternalInventoryRoute(run)).status).toBe(503)
  expect(run).toHaveBeenCalledOnce()
  database.execute.mockResolvedValueOnce([{ ok: 1 }])
  limit.mockResolvedValueOnce([{ organizationId: 'wrong-company', applicationId: 'affiliate', active: true }])
  expect((await withInternalInventoryRoute(run)).status).toBe(503)
  expect(run).toHaveBeenCalledOnce()
})
it('advertises internal metadata only for explicit canonical configuration without opening customer routes', () => {
  configure()
  expect(withInternalInventoryMetadata(origin => ({ origin })).status).toBe(200)
  vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', '')
  expect(withInternalInventoryMetadata(origin => ({ origin })).status).toBe(503)
})
