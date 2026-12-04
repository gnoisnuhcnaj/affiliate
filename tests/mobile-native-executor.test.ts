import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { executeNativeMobileCommand } from '@/connector/core/native-mobile-executor'
import type { CommandReceipt, CommandStore } from '@/connector/core/command-store'

function context() {
  let receipt: CommandReceipt | null = null
  const store: CommandStore = { read: async () => receipt, save: async (_id, value) => { receipt = value } }
  const release = vi.fn(async () => {})
  const lock = vi.fn(async () => release)
  const result = { content: [{ type: 'text' as const, text: 'Native unchanged result' }], structuredContent: { native: true } }
  const callTool = vi.fn(async (_name: string, _args: Record<string, unknown>, authorize: () => Promise<void>) => { await authorize(); return result })
  const checkpoint = vi.fn(async () => {})
  const acknowledge = vi.fn(async () => {})
  const command = { id: 'opaque-native-job', fingerprint: createHash('sha256').update('approved-job').digest('hex'), name: 'mobile_install_app', arguments: { device: 'ANDROID-A', path: 'approved.apk' } }
  const deps = { store, lock, transport: { callTool }, checkpoint, acknowledge, signal: new AbortController().signal }
  return { command, deps, result, release, receipt: () => receipt }
}

it('runs a native host/artifact/lifecycle command through a fresh checkpoint with durable no-replay receipt', async () => {
  const { command, deps, release, receipt, result } = context()
  deps.checkpoint.mockImplementation(async () => { expect(receipt()).toMatchObject({ status: 'started' }) })
  await expect(executeNativeMobileCommand(command, deps)).resolves.toEqual(result)
  expect(deps.transport.callTool).toHaveBeenCalledWith(command.name, command.arguments, expect.any(Function), deps.signal)
  expect(deps.acknowledge).toHaveBeenCalledWith(result)
  expect(receipt()).toMatchObject({ status: 'acknowledged' })
  expect(release).toHaveBeenCalledOnce()
  await expect(executeNativeMobileCommand(command, deps)).rejects.toThrow(/replay/)
  expect(deps.transport.callTool).toHaveBeenCalledOnce()
})

it('does not replay or release the lock after an uncertain native dispatch or lost acknowledgment', async () => {
  for (const stage of ['dispatch', 'acknowledge'] as const) {
    const { command, deps, release, receipt } = context()
    if (stage === 'dispatch') deps.transport.callTool.mockImplementationOnce(async (_name, _args, authorize) => { await authorize(); throw new Error('Transport lost') })
    else deps.acknowledge.mockRejectedValueOnce(new Error('ACK lost'))
    await expect(executeNativeMobileCommand(command, deps)).rejects.toThrow()
    expect(receipt()).toMatchObject({ status: 'started' })
    expect(release).not.toHaveBeenCalled()
    await expect(executeNativeMobileCommand(command, deps)).rejects.toThrow(/replay/)
    expect(deps.transport.callTool).toHaveBeenCalledOnce()
  }
})

it('retains the fence if a transport repeats the dispatch checkpoint', async () => {
  const { command, deps, release, result } = context()
  deps.transport.callTool.mockImplementationOnce(async (_name, _args, authorize) => {
    await authorize()
    await authorize()
    return result
  })
  await expect(executeNativeMobileCommand(command, deps)).rejects.toThrow(/checkpoint repeated/)
  expect(deps.checkpoint).toHaveBeenCalledOnce()
  expect(release).not.toHaveBeenCalled()
})

it('does not expose mutable caller arguments after waiting for the device lock', async () => {
  const { command, deps, result, release } = context()
  deps.lock.mockImplementationOnce(async () => {
    command.name = 'mobile_uninstall_app'
    command.arguments.path = 'not-approved.apk'
    return release
  })
  await expect(executeNativeMobileCommand(command, deps)).resolves.toEqual(result)
  expect(deps.transport.callTool).toHaveBeenCalledWith('mobile_install_app', { device: 'ANDROID-A', path: 'approved.apk' }, expect.any(Function), deps.signal)
})

it('releases the lock if authority is denied before dispatch but preserves the attempt receipt', async () => {
  const { command, deps, release, receipt } = context()
  deps.checkpoint.mockRejectedValueOnce(new Error('Revoked'))
  await expect(executeNativeMobileCommand(command, deps)).rejects.toThrow('Revoked')
  expect(release).toHaveBeenCalledOnce()
  expect(deps.acknowledge).not.toHaveBeenCalled()
  expect(receipt()).toMatchObject({ status: 'started' })
})
