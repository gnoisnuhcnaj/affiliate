import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DbConnection } from '@/db'
import { WorkspaceConflictError } from '@/lib/workspaces/errors'

const mock = vi.hoisted(() => ({
  session: vi.fn(),
  transaction: vi.fn(),
  permission: vi.fn(),
  staff: vi.fn(),
  list: vi.fn(),
  assign: vi.fn(),
  unassign: vi.fn(),
}))

vi.mock('@/lib/workspaces/session', () => ({ resolveWorkspaceSession: mock.session }))
vi.mock('@/lib/workspaces/transaction', () => ({ withWorkspaceTransaction: mock.transaction }))
vi.mock('@/lib/workspaces/access', () => ({ requireWorkspacePermission: mock.permission }))
vi.mock('@/lib/api-team', () => ({ getActiveStaffMember: mock.staff }))
vi.mock('@/lib/workspaces/device-account-slots', () => ({
  listWorkspaceDeviceAccountSlots: mock.list,
  assignAccountIdentityToDevice: mock.assign,
  unassignAccountIdentityFromDevice: mock.unassign,
}))

import { handleInternalInventoryDeviceSlots } from '@/lib/agent-auth/internal-inventory-device-slots'

const db = {} as unknown as DbConnection
const binding = {
  workspaceId: 'office',
  organizationId: 'company',
  applicationId: 'affiliate',
  origin: 'https://example.test',
}
const principal = { staffId: 'trusted-staff', issuer: 'https://auth.example.test/auth/v1' }

const req = (body?: unknown, origin = binding.origin) =>
  new Request(
    `${binding.origin}/api/internal-inventory/device-slots`,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  )

const run = (request: Request, cookie: string | undefined = 'opaque') =>
  handleInternalInventoryDeviceSlots(request, db, db, cookie, binding)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('AUTH_APP_ORIGIN', binding.origin)
  mock.staff.mockResolvedValue({ type: 'human', accountLevel: 'founder', role: 'admin' })
  mock.session.mockResolvedValue({ principal, context: binding })
  mock.transaction.mockImplementation(async (_db, _p, _w, operation) => operation(db))
})

afterEach(() => vi.unstubAllEnvs())

it('enforces same-origin POST, session cookie, and device connection grant', async () => {
  expect(
    (await run(req({ action: 'assign', deviceId: 'hp-a', identityUsername: 'sliceoflivou' }, 'https://evil.test'))).status,
  ).toBe(403)
  expect(
    (await handleInternalInventoryDeviceSlots(req(), db, db, undefined, binding)).status,
  ).toBe(401)
  mock.staff.mockResolvedValue({
    type: 'human',
    accountLevel: 'admin',
    role: 'admin',
    canManageDeviceConnections: false,
  })
  expect((await run(req())).status).toBe(403)
  expect(mock.list).not.toHaveBeenCalled()
})

it('rejects unknown caller fields like workspaceId and lists slots on GET', async () => {
  expect(
    (
      await run(
        req({
          action: 'assign',
          deviceId: 'hp-a',
          identityUsername: 'sliceoflivou',
          workspaceId: 'other',
        }),
      )
    ).status,
  ).toBe(400)

  const payload = { maxSlotsPerDevice: 2, slotsByDevice: {}, identities: [] }
  mock.list.mockResolvedValue(payload)
  const response = await run(req())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual(payload)
  expect(mock.permission).toHaveBeenCalledWith(db, principal, 'office', '/accounts', 'manage')
  expect(mock.list).toHaveBeenCalledWith(db, 'office')
})

it('assigns and unassigns device slots and maps capacity conflicts to 409', async () => {
  mock.assign.mockResolvedValueOnce({
    ok: true,
    deviceId: 'hp-a',
    identityUsername: 'sliceoflivou',
    slotNumber: 1,
    changed: true,
  })
  const okRes = await run(
    req({ action: 'assign', deviceId: 'hp-a', identityUsername: 'sliceoflivou', slotNumber: 1 }),
  )
  expect(okRes.status).toBe(200)
  expect(await okRes.json()).toMatchObject({ ok: true, slotNumber: 1 })

  mock.assign.mockRejectedValueOnce(
    new WorkspaceConflictError('Batas maksimal 2 akun per HP sudah tercapai pada perangkat ini'),
  )
  const conflictRes = await run(
    req({ action: 'assign', deviceId: 'hp-a', identityUsername: 'third_acc' }),
  )
  expect(conflictRes.status).toBe(409)
  expect(await conflictRes.json()).toEqual({
    error: 'Batas maksimal 2 akun per HP sudah tercapai pada perangkat ini',
  })

  mock.unassign.mockResolvedValueOnce({
    ok: true,
    removed: true,
    deviceId: 'hp-a',
    slotNumber: 1,
  })
  const unassignRes = await run(req({ action: 'unassign', identityUsername: 'sliceoflivou' }))
  expect(unassignRes.status).toBe(200)
  expect(await unassignRes.json()).toEqual({
    ok: true,
    removed: true,
    deviceId: 'hp-a',
    slotNumber: 1,
  })
})
