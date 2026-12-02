import { expect, it, vi } from 'vitest'
import { createWorkspaceInventoryClient, createWorkspaceLaunchClient, TemporaryHeartbeatError } from '@/connector/core/workspace-inventory'

const origin = 'https://staging.example.test'
const bridgeId = 'a'.repeat(21)
const token = `wbridge_${bridgeId}_${'b'.repeat(43)}`
const selected = { id: 'SELECTED', name: 'Test Android', state: 'online' } as const
const other = { id: 'OTHER', name: 'Other Android', state: 'online' } as const

it('pairs then reports only the operator-selected Android without polling for jobs', async () => {
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ token, bridgeId, workspaceId: 'staging', generation: 1 }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
  const client = createWorkspaceInventoryClient(origin, bridgeId, send)
  await expect(client.pair(`wpair_${'c'.repeat(32)}`)).resolves.toMatchObject({ token, bridgeId })
  await client.heartbeat(token, selected.id, [other, selected])
  await client.heartbeat(token, selected.id, [other])
  expect(send.mock.calls.map(([url, init]) => [url, init?.redirect, JSON.parse(String(init?.body))])).toEqual([
    [`${origin}/api/staging/workspace-inventory`, 'error', { action: 'pair', bridgeId, code: `wpair_${'c'.repeat(32)}` }],
    [`${origin}/api/staging/workspace-inventory`, 'error', { action: 'heartbeat', devices: [{ serial: selected.id, name: selected.name, state: 'device' }] }],
    [`${origin}/api/staging/workspace-inventory`, 'error', { action: 'heartbeat', devices: [] }],
  ])
  expect(new Headers(send.mock.calls[0][1]?.headers).has('authorization')).toBe(false)
  expect(new Headers(send.mock.calls[1][1]?.headers).get('authorization')).toBe(`Bearer ${token}`)
})

it('cancels an inventory report before dispatch or while reading a streamed acknowledgment', async () => {
  const before = new AbortController()
  before.abort()
  const noSend = vi.fn<typeof fetch>()
  await expect(createWorkspaceInventoryClient(origin, bridgeId, noSend).heartbeat(token, selected.id, [selected], before.signal)).rejects.toThrow()
  expect(noSend).not.toHaveBeenCalled()

  const stop = new AbortController()
  let reading!: () => void
  const started = new Promise<void>(resolve => { reading = resolve })
  const cancelled = vi.fn()
  const stream = new ReadableStream<Uint8Array>({ pull() { reading() }, cancel: cancelled })
  const send = vi.fn<typeof fetch>(async () => new Response(stream))
  const reporting = createWorkspaceInventoryClient(origin, bridgeId, send).heartbeat(token, selected.id, [selected], stop.signal)
  await started
  stop.abort()
  await expect(reporting).rejects.toThrow()
  expect(cancelled).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledOnce()
})

it('uses the fixed internal inventory endpoint only when explicitly selected', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }))
  await createWorkspaceInventoryClient(origin, bridgeId, send, 'internal').heartbeat(token, selected.id, [selected])
  expect(send.mock.calls[0][0]).toBe(`${origin}/api/internal-inventory/bridge`)
  expect(JSON.parse(String(send.mock.calls[0][1]?.body)).action).toBe('heartbeat')
})

it('retries only temporary internal status reports, never pairing, staging, or denied credentials', async () => {
  const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 503 })))
  const internal = createWorkspaceInventoryClient(origin, bridgeId, send, 'internal')
  await expect(internal.heartbeat(token, selected.id, [])).rejects.toBeInstanceOf(TemporaryHeartbeatError)
  await expect(internal.pair(`wpair_${'c'.repeat(32)}`)).rejects.not.toBeInstanceOf(TemporaryHeartbeatError)
  await expect(createWorkspaceInventoryClient(origin, bridgeId, send).heartbeat(token, selected.id, [])).rejects.not.toBeInstanceOf(TemporaryHeartbeatError)
  for (const status of [401, 403, 409]) {
    send.mockResolvedValueOnce(new Response(null, { status }))
    await expect(internal.heartbeat(token, selected.id, [])).rejects.not.toBeInstanceOf(TemporaryHeartbeatError)
  }
  send.mockRejectedValueOnce(new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }))
  await expect(internal.heartbeat(token, selected.id, [])).rejects.toBeInstanceOf(TemporaryHeartbeatError)
})

it('binds launch polling and dispatch to the dedicated staging endpoint', async () => {
  const claim = { jobId: 'fixture', serial: selected.id, claimToken: 'c'.repeat(43), fence: 1, expiresAt: '2026-11-19T15:00:00.000Z' }
  const send = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ job: { ...claim, serial: other.id } }))
    .mockResolvedValueOnce(Response.json({ job: claim }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ status: 'unknown' }))
  const client = createWorkspaceLaunchClient(origin, bridgeId, send)
  await expect(client.poll(token, selected.id)).rejects.toThrow('selected device')
  await expect(client.poll(token, selected.id)).resolves.toEqual(claim)
  await client.authorizeDispatch(token, claim)
  await expect(client.complete(token, claim, 'foreground_verified')).rejects.toThrow()
  expect(send.mock.calls.every(([url]) => url === `${origin}/api/staging/workspace-launch`)).toBe(true)
})

it('rejects ambiguous inventory, mismatched credentials and oversized acknowledgments', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('x'.repeat(8193)))
  const client = createWorkspaceInventoryClient(origin, bridgeId, send)
  await expect(client.heartbeat(token, selected.id, [selected, selected])).rejects.toThrow('Ambiguous')
  await expect(client.heartbeat(token.replace(bridgeId, 'z'.repeat(21)), selected.id, [selected])).rejects.toThrow('credential')
  expect(send).not.toHaveBeenCalled()
  await expect(client.heartbeat(token, selected.id, [selected])).rejects.toThrow('too large')
  expect(() => createWorkspaceInventoryClient('http://staging.example.test', bridgeId, send)).toThrow('HTTPS')
})
