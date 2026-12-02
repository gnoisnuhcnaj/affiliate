// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InternalInventorySetup } from '@/components/internal-inventory-setup'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('does not offer activation when server prerequisites are missing', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'not_ready' })))
  render(<InternalInventorySetup onActivated={vi.fn()} />)
  await screen.findByText(/Layanan server belum disiapkan/)
  expect(screen.queryByRole('button', { name: 'Aktifkan koneksi perangkat' })).toBeNull()
})
it('validates name on click, sends no identity and refreshes connections after activation', async () => {
  const fetcher = vi.fn(async (_input: unknown, init?: RequestInit) => Response.json({ status: init?.method === 'POST' ? 'active' : 'ready' }))
  vi.stubGlobal('fetch', fetcher)
  const refreshed = vi.fn(async () => {})
  render(<InternalInventorySetup onActivated={refreshed} />)
  const activate = await screen.findByRole('button', { name: 'Aktifkan koneksi perangkat' })
  expect(activate.hasAttribute('disabled')).toBe(false)
  fireEvent.click(activate)
  expect(screen.getByText('Isi nama workspace, maksimal 100 karakter.')).toBeTruthy()
  expect(fetcher.mock.calls.some(([,init])=>init?.method==='POST')).toBe(false)
  fireEvent.change(screen.getByLabelText('Nama workspace perusahaan'),{target:{value:'Kantor'}})
  fireEvent.click(activate)
  await waitFor(()=>expect(refreshed).toHaveBeenCalledOnce())
  expect(fetcher).toHaveBeenCalledWith('/api/internal-inventory/setup',expect.objectContaining({body:JSON.stringify({name:'Kantor'})}))
})
