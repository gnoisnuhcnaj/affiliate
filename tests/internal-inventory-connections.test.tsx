// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InternalInventoryConnections } from '@/components/internal-inventory-connections'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const bridgeId = 'a'.repeat(21)
const row = { id: bridgeId, name: 'Office PC', paired: true, pairingExpiresAt: null, lastSeenAt: new Date().toISOString(), revokedAt: null, devices: [{ id: 'device', name: 'Office Android', state: 'device', lastSeenAt: new Date().toISOString() }] }
it('validates an empty name on click and sends only the entered name, not workspace identity', async () => {
  const fetcher = vi.fn(async (_url, init?: RequestInit) => Response.json(init?.method === 'POST' ? { pairing: { origin: 'https://example.test', bridgeId, code: `wpair_${'b'.repeat(32)}` }, expiresAt: '2099-01-01T00:00:00Z' } : { connections: [] }))
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Belum ada komputer yang dipasangkan.')
  const create = screen.getByRole('button', { name: 'Buat pairing Windows' })
  expect(create.hasAttribute('disabled')).toBe(false)
  fireEvent.click(create)
  expect(screen.getByText('Isi nama komputer, maksimal 100 karakter.')).toBeTruthy()
  expect(fetcher.mock.calls.every(([, init]) => !init?.method)).toBe(true)
  fireEvent.change(screen.getByLabelText('Nama komputer'), { target: { value: 'Office PC' } })
  fireEvent.click(create)
  await screen.findByRole('button', { name: 'Unduh pairing internal' })
  expect(fetcher).toHaveBeenCalledWith('/api/internal-inventory/connections', expect.objectContaining({ body: JSON.stringify({ action: 'create', name: 'Office PC' }) }))
})
it('requires confirmation before revoking and refetches status after success', async () => {
  let revoked = false
  const fetcher = vi.fn(async (_url, init?: RequestInit) => {
    if (init?.method === 'POST') { revoked = true; return Response.json({ revoked: true }) }
    return Response.json({ connections: [{ ...row, revokedAt: revoked ? new Date().toISOString() : null }] })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText(/online · laporan terbaru/)
  fireEvent.click(screen.getByRole('button', { name: 'Cabut koneksi Office PC' }))
  expect(screen.getByRole('alertdialog')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
  expect(revoked).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Cabut koneksi Office PC' }))
  fireEvent.click(screen.getByRole('button', { name: 'Ya, cabut koneksi' }))
  await screen.findByText('Akses dicabut')
  expect(fetcher).toHaveBeenCalledWith('/api/internal-inventory/connections', expect.objectContaining({ body: JSON.stringify({ action: 'revoke', bridgeId }) }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.queryByText(/online · laporan terbaru/)).toBeNull()
})
it('hides previously loaded status when a later refresh is denied', async () => {
  const fetcher = vi.fn(async () => Response.json({ connections: [row] }))
  vi.stubGlobal('fetch', fetcher)
  render(<InternalInventoryConnections />)
  await screen.findByText('Heartbeat terbaru')
  fetcher.mockResolvedValue(new Response(null, { status: 403 }))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh status koneksi' }))
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Heartbeat terbaru')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Cabut koneksi Office PC' })).toBeNull()
})
it('does not call stale inventory online and shows load failures without fabricating connection success', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ connections: [{ ...row, lastSeenAt: '2000-01-01T00:00:00Z', devices: [{ ...row.devices[0], lastSeenAt: '2000-01-01T00:00:00Z' }] }] })))
  const view = render(<InternalInventoryConnections />)
  await screen.findByText('Heartbeat tidak terbaru')
  expect(screen.queryByText(/online · laporan terbaru/)).toBeNull()
  view.unmount()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })))
  render(<InternalInventoryConnections />)
  await screen.findByText(/Status koneksi belum dapat dimuat/)
  expect(screen.queryByText('Heartbeat terbaru')).toBeNull()
})
