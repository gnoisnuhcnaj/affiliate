import { expect, it, vi } from 'vitest'
import { createWorkspaceInventoryReporter } from '@/connector/core/workspace-inventory-reporter'

const token = `wbridge_${'a'.repeat(21)}_${'b'.repeat(43)}`
const selected = { id: 'SELECTED', name: 'Android Test', platform: 'android' as const, type: 'real' as const, state: 'online' as const }
const other = { ...selected, id: 'OTHER' }
function fixture() {
  const listDevices = vi.fn(async () => [selected, other])
  const heartbeat = vi.fn(async () => {})
  const reporter = createWorkspaceInventoryReporter({ selectedSerial: selected.id, token, mcp: { listDevices }, client: { heartbeat } })
  return { reporter, listDevices, heartbeat }
}
it('reuses one selected-device binding for successive heartbeats without polling or control calls', async () => {
  const f=fixture()
  await f.reporter.runOnce()
  await f.reporter.runOnce()
  expect(f.listDevices).toHaveBeenCalledTimes(2)
  expect(f.heartbeat).toHaveBeenNthCalledWith(1,token,selected.id,[selected],expect.any(AbortSignal))
  expect(f.heartbeat).toHaveBeenNthCalledWith(2,token,selected.id,[selected],expect.any(AbortSignal))
})
it('reports missing selected device as empty and never substitutes a different device', async () => {
  const f=fixture();f.listDevices.mockResolvedValueOnce([other])
  await f.reporter.runOnce()
  expect(f.heartbeat).toHaveBeenCalledWith(token,selected.id,[],expect.any(AbortSignal))
})
it('stops after heartbeat rejection instead of retrying a revoked credential', async () => {
  const f=fixture();f.heartbeat.mockRejectedValueOnce(new Error('HTTP401'))
  await expect(f.reporter.runOnce()).rejects.toThrow('HTTP401')
  await expect(f.reporter.runOnce()).rejects.toThrow(/stopped/)
  expect(f.heartbeat).toHaveBeenCalledOnce()
})
it('backs off only for temporary internal heartbeats and reads the selected device again after recovery', async () => {
  const { TemporaryHeartbeatError } = await import('@/connector/core/workspace-inventory')
  const f = fixture()
  f.heartbeat.mockRejectedValueOnce(new TemporaryHeartbeatError()).mockRejectedValueOnce(new TemporaryHeartbeatError())
  expect((await f.reporter.runOnce()).delay).toBe(20_000)
  expect((await f.reporter.runOnce()).delay).toBe(40_000)
  f.listDevices.mockResolvedValueOnce([other])
  expect(await f.reporter.runOnce()).toMatchObject({ delay: 10_000, status: 'Menunggu HP yang dipasangkan' })
  expect(f.heartbeat).toHaveBeenLastCalledWith(token, selected.id, [], expect.any(AbortSignal))
  f.reporter.stop()
  await expect(f.reporter.runOnce()).rejects.toThrow(/stopped/)
})
it('stop aborts an in-flight heartbeat and prevents later reports', async () => {
  const f=fixture()
  f.heartbeat.mockImplementationOnce(async(...args:unknown[])=>{
    const signal=args[3] as AbortSignal
    f.reporter.stop()
    signal.throwIfAborted()
  })
  await expect(f.reporter.runOnce()).rejects.toThrow()
  await expect(f.reporter.runOnce()).rejects.toThrow(/stopped/)
})
it('rejects ambiguous selected inventory and concurrent runs', async () => {
  const f=fixture();f.listDevices.mockResolvedValueOnce([selected,selected])
  await expect(f.reporter.runOnce()).rejects.toThrow(/ambiguous/)
  expect(f.heartbeat).not.toHaveBeenCalled()
  const g=fixture();let resolve!:()=>void
  g.listDevices.mockImplementationOnce(async()=>{await new Promise<void>(r=>{resolve=r});return [selected]})
  const run=g.reporter.runOnce()
  await expect(g.reporter.runOnce()).rejects.toThrow(/busy/)
  resolve();await run
})
it('reports all connected physical devices via heartbeatDevices when allDevices mode is enabled', async () => {
  const listDevices = vi.fn(async () => [selected, other])
  const heartbeatDevices = vi.fn(async () => {})
  const reporter = createWorkspaceInventoryReporter({
    allDevices: true,
    token,
    mcp: { listDevices },
    client: { heartbeatDevices },
  })
  expect(await reporter.runOnce()).toEqual({ delay: 10_000, status: 'Terhubung · multi-HP aktif' })
  expect(heartbeatDevices).toHaveBeenCalledWith(token, [selected, other], expect.any(AbortSignal))
  listDevices.mockResolvedValueOnce([])
  expect(await reporter.runOnce()).toEqual({ delay: 10_000, status: 'Menunggu HP dicolokkan ke USB' })
  expect(heartbeatDevices).toHaveBeenLastCalledWith(token, [], expect.any(AbortSignal))
})
