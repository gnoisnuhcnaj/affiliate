// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConnectPc } from '@/components/connect-pc'
import { linkConfirmation } from '@/connector/protocol/connector-link'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const LINK = { bridgeId: 'p'.repeat(21), proof: 'a1'.repeat(32), name: 'PC-KANTOR' }
const fresh = () => new Date().toISOString()
let computer: Record<string, unknown> | null
let phones: Record<string, unknown>[]
let states: Record<string, unknown[]>
let locked: boolean
const posts: Record<string, unknown>[] = []
let linkAnswer: () => Response

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  computer = null
  phones = []
  states = {}
  locked = false
  posts.length = 0
  push.mockClear()
  linkAnswer = () => Response.json({ linked: true })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      posts.push(body)
      return body.action === 'link' ? linkAnswer() : Response.json({ ok: true })
    }
    if (url.endsWith('/connections')) {
      return Response.json({ installerVersion: '1.0.0', connections: computer ? [{ ...computer, revokedAt: null, devices: phones }] : [] })
    }
    const health = Object.fromEntries(phones.map((phone) => [phone.id, { screenLocked: locked, telemetryUpdatedAt: fresh() }]))
    return Response.json({ deviceHealthByDevice: health, platformStatesByDevice: states, deviceCheckMetaByDevice: {} })
  }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** One round of the page asking the server how things stand. */
const nextLook = () => act(async () => void (await vi.advanceTimersByTimeAsync(3100)))
const current = () => screen.getAllByRole('listitem').find((item) => item.getAttribute('aria-current') === 'step')?.textContent ?? ''

it('takes a first-time user from one click to a working phone without any other button', async () => {
  render(<ConnectPc link={LINK} />)
  expect(screen.getByText('PC-KANTOR')).toBeTruthy()
  expect(screen.getByText(linkConfirmation(LINK.proof))).toBeTruthy()

  computer = { id: LINK.bridgeId, name: LINK.name, paired: false, lastSeenAt: null }
  fireEvent.click(screen.getByRole('button', { name: 'Hubungkan PC ini' }))
  await screen.findByText('Siapkan HP pertama')
  expect(posts).toEqual([{ action: 'link', ...LINK }])
  await nextLook()
  expect(current()).toContain('Menunggu aplikasi di PC menyelesaikan koneksi')

  computer = { ...computer, paired: true, lastSeenAt: fresh() }
  await nextLook()
  expect(current()).toMatch(/Colok HP ke PC.*Debugging USB/)

  phones = [{ id: 'hp', name: 'HP baru', state: 'unauthorized', lastSeenAt: fresh() }]
  await nextLook()
  expect(current()).toContain('Izinkan debugging USB?')

  phones = [{ id: 'hp', name: 'Galaxy A30', state: 'device', lastSeenAt: fresh() }]
  locked = true
  await nextLook()
  expect(current()).toContain('Layar HP masih terkunci')

  locked = false
  await nextLook()
  expect(current()).toContain('PC sedang membuka aplikasi di HP')

  states = { hp: [{ platform: 'shopee', loginState: 'logged_in', activeHandle: '@livou' }] }
  await nextLook()
  expect(screen.getByText('Galaxy A30 siap dipakai')).toBeTruthy()
  expect(screen.getByText('@livou')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Selesai' }))
  expect(push).toHaveBeenCalledWith('/accounts?tab=devices')
})

it('helps when the phone is seen but cannot be moved, with the switch that brand needs', async () => {
  computer = { id: LINK.bridgeId, name: LINK.name, paired: true, lastSeenAt: fresh() }
  phones = [{ id: 'hp', name: 'Redmi', state: 'device', lastSeenAt: fresh() }]
  states = { hp: [{ platform: 'shopee', loginState: 'check_failed' }] }
  render(<ConnectPc link={LINK} />)
  fireEvent.click(screen.getByRole('button', { name: 'Hubungkan PC ini' }))
  expect(await screen.findByText('HP terbaca, tapi belum bisa digerakkan dari PC.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Cek lagi' }))
  await vi.waitFor(() => expect(posts.at(-1)).toEqual({ action: 'queue_device_check', deviceId: 'hp' }))
})

it('explains a refused request and an incomplete link', async () => {
  linkAnswer = () => Response.json({ error: 'Permintaan ini sudah dipakai. Buka ulang aplikasinya di PC.' }, { status: 409 })
  render(<ConnectPc link={LINK} />)
  fireEvent.click(screen.getByRole('button', { name: 'Hubungkan PC ini' }))
  expect(await screen.findByText(/sudah dipakai/)).toBeTruthy()
  cleanup()
  render(<ConnectPc link={null} />)
  expect(screen.getByText('Buka dari aplikasi di PC')).toBeTruthy()
})
