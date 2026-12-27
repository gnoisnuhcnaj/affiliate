import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DbConnection } from '@/db'
import { WorkspaceConflictError } from '@/lib/workspaces/errors'

const mock = vi.hoisted(() => ({
  session: vi.fn(),
  transaction: vi.fn(),
  permission: vi.fn(),
  staff: vi.fn(),
  flows: { activateFlow: vi.fn(), deactivateFlow: vi.fn(), listBrokenFlows: vi.fn(), listProvenUploads: vi.fn(), listDeviceFlows: vi.fn(), queueFlowTest: vi.fn() },
}))

vi.mock('@/lib/workspaces/session', () => ({ resolveWorkspaceSession: mock.session }))
vi.mock('@/lib/workspaces/transaction', () => ({ withWorkspaceTransaction: mock.transaction }))
vi.mock('@/lib/workspaces/access', () => ({ requireWorkspacePermission: mock.permission }))
vi.mock('@/lib/api-team', () => ({ getActiveStaffMember: mock.staff }))
vi.mock('@/lib/mobile-flows', () => mock.flows)
vi.mock('@/lib/phone-jobs', () => ({ listLastPhoneJobs: async () => [] }))

import { handleInternalInventoryMobileFlows } from '@/lib/agent-auth/internal-inventory-mobile-flows'

const db = {} as unknown as DbConnection
const binding = {
  workspaceId: 'office',
  organizationId: 'company',
  applicationId: 'affiliate',
  origin: 'https://example.test',
}
const url = `${binding.origin}/api/internal-inventory/mobile-flows`
const post = (body: unknown, origin = binding.origin) =>
  new Request(url, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
const run = (request: Request, cookie: string | undefined = 'opaque') =>
  handleInternalInventoryMobileFlows(request, db, db, cookie, binding)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_APP_ORIGIN', binding.origin)
  mock.staff.mockResolvedValue({ type: 'human', name: 'Rina', accountLevel: 'founder', role: 'admin' })
  mock.session.mockResolvedValue({ principal: { staffId: 'staff' }, context: binding })
  mock.transaction.mockImplementation(async (_db, _p, _w, operation) => operation(db))
})

afterEach(() => vi.unstubAllEnvs())

it('is closed to other origins, missing sessions, and people without device access', async () => {
  expect((await run(post({ action: 'activate', flowId: 'f1' }, 'https://evil.test'))).status).toBe(403)
  expect((await handleInternalInventoryMobileFlows(new Request(url), db, db, undefined, binding)).status).toBe(401)
  mock.staff.mockResolvedValue({ type: 'human', accountLevel: 'admin', role: 'admin', canManageDeviceConnections: false })
  expect((await run(post({ action: 'activate', flowId: 'f1' }))).status).toBe(403)
  expect(mock.flows.activateFlow).not.toHaveBeenCalled()
})

it('lists broken flows, or one phone in detail', async () => {
  mock.flows.listBrokenFlows.mockResolvedValue([{ deviceId: 'hp-a', platform: 'shopee', kind: 'read_metrics' }])
  mock.flows.listProvenUploads.mockResolvedValue([{ deviceId: 'hp-a', platform: 'tiktok' }])
  mock.flows.listDeviceFlows.mockResolvedValue([])
  expect(await (await run(new Request(url))).json()).toEqual({
    broken: [{ deviceId: 'hp-a', platform: 'shopee', kind: 'read_metrics' }],
    proven: [{ deviceId: 'hp-a', platform: 'tiktok' }],
    lastJobs: [],
  })
  expect(await (await run(new Request(`${url}?deviceId=hp-a`))).json()).toEqual({ flows: [] })
  expect(mock.flows.listDeviceFlows).toHaveBeenCalledWith(db, 'office', 'hp-a')
})

it('acts in the name of the signed-in person and explains conflicts', async () => {
  expect((await run(post({ action: 'activate', flowId: 'f1' }))).status).toBe(200)
  expect(mock.flows.activateFlow).toHaveBeenCalledWith(db, 'office', 'f1', 'Rina')
  mock.flows.queueFlowTest.mockRejectedValue(new WorkspaceConflictError('Masih ada uji yang berjalan'))
  const conflict = await run(post({ action: 'test', flowId: 'f1' }))
  expect(conflict.status).toBe(409)
  expect(await conflict.json()).toEqual({ error: 'Masih ada uji yang berjalan' })
  expect((await run(post({ action: 'activate', flowId: 'f1', workspaceId: 'other' }))).status).toBe(400)
})
