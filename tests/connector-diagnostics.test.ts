import { expect, it, vi } from 'vitest'
import { ConnectorFailure, connectorDiagnostic, listOnlinePhysicalAdbSerials, summarizeAdbInventory } from '@/connector/core/diagnostics'
import { recoverRead } from '@/connector/core/read-recovery'
it('summarizes ADB states without leaking device identifiers or raw diagnostics', () => {
  expect(summarizeAdbInventory('List of devices attached\nSECRET-SERIAL device model:private\nB unauthorized\nC offline\n')).toEqual({ online: 1, unauthorized: 1, offline: 1 })
  expect(summarizeAdbInventory('List of devices attached\n')).toEqual({ online: 0, offline: 0, unauthorized: 0 })
  expect(() => summarizeAdbInventory('SECRET-TOKEN backend error')).toThrow(ConnectorFailure)
  expect(JSON.stringify(connectorDiagnostic(new Error('SECRET-TOKEN SECRET-SERIAL screen text')))).not.toContain('SECRET')
})
it('lists only online physical Android serials and excludes emulators, offline, unauthorized, or invalid entries', () => {
  expect(
    listOnlinePhysicalAdbSerials(
      'List of devices attached\n' +
        'GALAXY-A30-01 device product:a30dx model:SM_A305F\n' +
        'S22-OFFICE-01 device product:r0s model:SM_S901E\n' +
        'emulator-5554 device product:sdk_gphone64\n' +
        'UNAUTH-01 unauthorized transport_id:4\n' +
        'OFFLINE-01 offline transport_id:5\n' +
        '-BAD-FLAG device\n',
    ),
  ).toEqual(['GALAXY-A30-01', 'S22-OFFICE-01'])
  expect(listOnlinePhysicalAdbSerials('List of devices attached\n')).toEqual([])
  expect(() => listOnlinePhysicalAdbSerials('not valid adb output')).toThrow(ConnectorFailure)
})
it('bounds retry to safe preclaim stages, never claim/completion or revoked access', async () => {
  const read = vi.fn().mockRejectedValue(new ConnectorFailure('inventory'))
  const wait = vi.fn(async (ms: number, signal: AbortSignal) => { expect(ms).toBeGreaterThan(0); signal.throwIfAborted() })
  await expect(recoverRead(read, new AbortController().signal, wait)).rejects.toThrow(ConnectorFailure)
  expect(read).toHaveBeenCalledTimes(3); expect(wait.mock.calls.map(args => args[0])).toEqual([1000, 3000])
  for (const error of [new ConnectorFailure('claim'), new ConnectorFailure('completion'), new ConnectorFailure('heartbeat', 'unauthorized')]) {
    const unsafe = vi.fn().mockRejectedValue(error)
    await expect(recoverRead(unsafe, new AbortController().signal, wait)).rejects.toThrow()
    expect(unsafe).toHaveBeenCalledOnce()
  }
})
it('treats empty inventory as success and stops during backoff without late retry', async () => {
  expect(await recoverRead(async () => [], new AbortController().signal)).toEqual([])
  const abort = new AbortController(), read = vi.fn().mockRejectedValue(new ConnectorFailure('initialize'))
  await expect(recoverRead(read, abort.signal, async () => { abort.abort() })).rejects.toThrow()
  expect(read).toHaveBeenCalledOnce()
})
