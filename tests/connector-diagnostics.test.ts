import { expect, it, vi } from 'vitest'
import { ConnectorFailure, connectorDiagnostic, summarizeAdbInventory } from '@/connector/core/diagnostics'
import { recoverRead } from '@/connector/core/read-recovery'
it('summarizes ADB states without leaking device identifiers or raw diagnostics', () => {
  expect(summarizeAdbInventory('List of devices attached\nSECRET-SERIAL device model:private\nB unauthorized\nC offline\n')).toEqual({ online: 1, unauthorized: 1, offline: 1 })
  expect(summarizeAdbInventory('List of devices attached\n')).toEqual({ online: 0, offline: 0, unauthorized: 0 })
  expect(() => summarizeAdbInventory('SECRET-TOKEN backend error')).toThrow(ConnectorFailure)
  expect(JSON.stringify(connectorDiagnostic(new Error('SECRET-TOKEN SECRET-SERIAL screen text')))).not.toContain('SECRET')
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
