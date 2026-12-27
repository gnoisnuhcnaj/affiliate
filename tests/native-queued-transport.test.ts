import { expect, it, vi } from 'vitest'
import { NativeOutcomeError, createNativeQueuedTransport } from '@/lib/agent-mcp/native-queued-transport'

const tool = { name: 'mobile_native_tool', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' } } } }
const result = { content: [{ type: 'text' as const, text: 'native result' }], structuredContent: { intact: true } }
function fixture() {
  const operations = {
    listTools: vi.fn(async () => [tool]),
    enqueue: vi.fn(async () => ({ id: 'job-a', status: 'queued', operationId: 'stored-operation' })),
    readResult: vi.fn(async () => ({ id: 'job-a', status: 'completed', result })),
  }
  const operationId = vi.fn(() => 'host-supplied-operation')
  const transport = createNativeQueuedTransport({ operations, operationId, signal: new AbortController().signal, pollMs: 1, timeoutMs: 1000 })
  return { operations, operationId, transport }
}
it('enqueues once and reads the same durable operation until the native result exists', async () => {
  const f = fixture()
  f.operations.readResult.mockResolvedValueOnce({ id: 'job-a', status: 'claimed', result: undefined as unknown as typeof result })
  expect(await f.transport.callTool(tool.name, { device: 'A' }, async () => {})).toEqual(result)
  expect(f.operations.enqueue).toHaveBeenCalledExactlyOnceWith('host-supplied-operation', { name: tool.name, arguments: { device: 'A' } })
  expect(f.operationId).toHaveBeenCalledOnce()
  // A reused request number is stored under a name of its own; the answer is read from there.
  expect(f.operations.readResult.mock.calls).toEqual([['stored-operation'], ['stored-operation']])
})
it('does not enqueue on revoked authority and never repeats admission after an uncertain result', async () => {
  const f = fixture()
  await expect(f.transport.callTool(tool.name, {}, async () => { throw new Error('Revoked') })).rejects.toThrow('Revoked')
  expect(f.operations.enqueue).not.toHaveBeenCalled()
  f.operations.readResult.mockResolvedValueOnce({ id: 'job-a', status: 'unknown', result: undefined as unknown as typeof result })
  await expect(f.transport.callTool(tool.name, {}, async () => {})).rejects.toThrow('do not replay')
  expect(f.operations.enqueue).toHaveBeenCalledOnce()
})
it('does not return another job result or let policy mutate arguments', async () => {
  const f = fixture()
  const input = { device: 'A' }
  await f.transport.callTool(tool.name, input, async call => {
    input.device = 'B'
    Object.assign(call.arguments, { device: 'C' })
  })
  expect(f.operations.enqueue).toHaveBeenCalledWith('host-supplied-operation', { name: tool.name, arguments: { device: 'A' } })
  f.operations.readResult.mockResolvedValueOnce({ id: 'other-job', status: 'completed', result })
  await expect(f.transport.callTool(tool.name, {}, async () => {})).rejects.toThrow('identity changed')
})
it('enqueues directly using prefetched catalog snapshot without extra listTools calls and rejects unknown tools', async () => {
  const f = fixture()
  const transport = createNativeQueuedTransport({
    operations: f.operations,
    operationId: f.operationId,
    signal: new AbortController().signal,
    pollMs: 1,
    timeoutMs: 1000,
    prefetchedTools: [tool],
  })
  await expect(transport.callTool(tool.name, { device: 'A' }, async () => {})).resolves.toEqual(result)
  expect(f.operations.listTools).not.toHaveBeenCalled()
  expect(f.operations.enqueue).toHaveBeenCalledOnce()
  await expect(transport.callTool('mobile_unknown_tool', {}, async () => {})).rejects.toThrow(/not discovered/)
  expect(f.operations.enqueue).toHaveBeenCalledOnce()
})
it('cancellation after enqueue does not replay or pretend an action was cancelled remotely', async () => {
  const f = fixture(), stop = new AbortController()
  f.operations.readResult.mockImplementationOnce(async () => {
    stop.abort()
    return { id: 'job-a', status: 'claimed', result: undefined as unknown as typeof result }
  })
  await expect(f.transport.callTool(tool.name, {}, async () => {}, stop.signal)).rejects.toThrow(/may or may not/)
  expect(f.operations.enqueue).toHaveBeenCalledOnce()
})
it('says whether the phone may have acted when the office PC does not answer', async () => {
  for (const [withdrawn, message] of [[true, /did not carry out/], [false, /may or may not/]] as const) {
    const f = fixture()
    const waiting = { id: 'job-a', status: 'queued', result: undefined as unknown as typeof result }
    const operations = { ...f.operations, readResult: vi.fn(async () => waiting), withdraw: vi.fn(async () => withdrawn) }
    const transport = createNativeQueuedTransport({ operations, operationId: f.operationId, signal: new AbortController().signal, pollMs: 1, timeoutMs: 20 })
    const failure = transport.callTool(tool.name, {}, async () => {})
    await expect(failure).rejects.toThrow(message)
    await expect(failure).rejects.toBeInstanceOf(NativeOutcomeError)
    expect(operations.withdraw).toHaveBeenCalledExactlyOnceWith('stored-operation')
  }
  const f = fixture()
  f.operations.readResult.mockResolvedValueOnce({ id: 'job-a', status: 'cancelled', result: undefined as unknown as typeof result })
  await expect(f.transport.callTool(tool.name, {}, async () => {})).rejects.toThrow(/did not carry out/)
})
it('filters mobile_list_available_devices results on the server strictly to OAuth-delegated serials', async () => {
  const listTool = { name: 'mobile_list_available_devices', inputSchema: { type: 'object' as const, properties: {} } }
  const multiPhoneResult = {
    content: [{
      type: 'text' as const,
      text: JSON.stringify({
        devices: [
          { id: 'S22-OFFICE', name: 'Galaxy S22', platform: 'android', type: 'real', state: 'online' },
          { id: 'GALAXY-A30', name: 'Galaxy A30', platform: 'android', type: 'real', state: 'online' },
        ],
      }),
    }],
  }
  const readDelegatedSerials = vi.fn(async () => ['GALAXY-A30'])
  const operations = {
    listTools: vi.fn(async () => [listTool]),
    enqueue: vi.fn(async () => ({ id: 'job-list', status: 'queued', operationId: 'op-list-devices' })),
    readResult: vi.fn(async () => ({ id: 'job-list', status: 'completed', result: multiPhoneResult })),
    readDelegatedSerials,
  }
  const transport = createNativeQueuedTransport({
    operations,
    operationId: () => 'op-list-devices',
    signal: new AbortController().signal,
    pollMs: 1,
    timeoutMs: 1000,
  })
  const filtered = await transport.callTool('mobile_list_available_devices', {}, async () => {})
  expect(readDelegatedSerials).toHaveBeenCalledOnce()
  const item = filtered.content[0]
  if (!item || item.type !== 'text') throw new Error('Expected text content')
  expect(JSON.parse(item.text)).toEqual({
    devices: [{ id: 'GALAXY-A30', name: 'Galaxy A30', platform: 'android', type: 'real', state: 'online' }],
  })
})
