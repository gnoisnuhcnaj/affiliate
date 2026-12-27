// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConnectClaudeGuide } from '@/components/connect-claude-guide'

const URL_MCP = 'https://example.test/api/agent-mcp/native'
const grant = (id: string, scope = 'devices:control') => ({
  id, scope, clientName: 'Claude', workspaceName: 'Kantor', deviceNames: ['Galaxy A30'], expiresAt: '2099-01-01T00:00:00.000Z',
})
let grants: ReturnType<typeof grant>[]
let status: number
const copied = vi.fn(async () => undefined)

beforeEach(() => {
  vi.useFakeTimers()
  grants = []
  status = 200
  copied.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copied } })
  vi.stubGlobal('fetch', vi.fn(async () => (status === 200 ? Response.json({ mcpUrl: URL_MCP, grants }) : new Response(null, { status }))))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

it('goes from copying the address to connected without a "next" button', async () => {
  // Someone else is connected already; that must not look like this person being done.
  grants = [grant('lama')]
  const onFinish = vi.fn()
  render(<ConnectClaudeGuide onFinish={onFinish} />)
  await wait()
  expect(screen.queryByText('Claude terhubung')).toBeNull()
  expect(screen.queryByRole('link', { name: /Buka Claude/ })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Salin' }))
  await wait()
  expect(copied).toHaveBeenCalledWith(URL_MCP)
  expect(screen.getByRole('link', { name: /Buka Claude/ }).getAttribute('href')).toBe('https://claude.ai/customize/connectors')

  // Permission to read the status only is not enough to move a phone.
  grants = [grant('lama'), grant('baca', 'devices:read')]
  await wait(3000)
  expect(screen.queryByText('Claude terhubung')).toBeNull()
  grants = [...grants, grant('baru')]
  await wait(3000)
  expect(screen.getByText('Claude terhubung')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Selesai' }))
  expect(onFinish).toHaveBeenCalledOnce()
})

it('keeps the address on screen when copying fails, and says when phone control is off', async () => {
  copied.mockRejectedValue(new Error('denied'))
  render(<ConnectClaudeGuide onFinish={() => undefined} />)
  await wait()
  fireEvent.click(screen.getByRole('button', { name: 'Salin' }))
  await wait()
  expect(screen.getByText(/Belum tersalin/)).toBeTruthy()
  expect((screen.getByLabelText('Salin alamat HP Anda') as HTMLInputElement).value).toBe(URL_MCP)
  cleanup()

  status = 503
  render(<ConnectClaudeGuide onFinish={() => undefined} />)
  await wait()
  expect(screen.getByText(/Kendali HP belum aktif/)).toBeTruthy()
})
