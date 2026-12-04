// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NativeAgentAccess } from '@/components/native-agent-access'

// happy-dom cancels native Web Animations with rejected promises on cleanup.
vi.mock('motion/react', async (original) => {
  const React = await import('react')
  const actual = await original<typeof import('motion/react')>()
  const cache = new Map<string, React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>>()
  const motion = new Proxy({}, { get: (_target, tag: string) => {
    if (!cache.has(tag)) cache.set(tag, React.forwardRef(function MotionTestElement(props: Record<string, unknown>, ref) {
      const clean = Object.fromEntries(Object.entries(props).filter(([key]) => !['initial', 'animate', 'exit', 'transition', 'layout', 'layoutRoot', 'layoutId', 'layoutScroll', 'variants', 'custom', 'whileHover', 'whileTap', 'onAnimationComplete'].includes(key)))
      return React.createElement(tag, { ...clean, ref })
    }))
    return cache.get(tag)
  } })
  return { ...actual, motion, AnimatePresence: ({ children }: { children: React.ReactNode }) => children, useReducedMotion: () => true }
})

vi.mock('@/components/agent-consent-flow', () => ({
  AgentConsentFlow: (props: { endpoint: string; controlKind: string }) => (
    <p>Consent {props.controlKind}: {props.endpoint}</p>
  ),
}))
vi.mock('@/components/agent-grant-flow', () => ({
  AgentGrantFlow: (props: { endpoint: string }) => <p>Grants: {props.endpoint}</p>,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const props = {
  workspaceId: 'office',
  mcpUrl: 'https://example.test/api/agent-mcp/native',
  pendingConsent: true,
}

it('renders Remote MCP heading, readonly URL, copy button, client tabs, grants, and collapsed manual registration', async () => {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

  render(<NativeAgentAccess {...props} />)
  expect(screen.getByText('Remote MCP')).toBeTruthy()
  expect(screen.getByText('Consent native: /api/agent-mcp/native/auth/office')).toBeTruthy()
  expect(screen.getByText('Grants: /api/agent-mcp/native/auth/office')).toBeTruthy()

  const urlInput = screen.getByLabelText('Alamat Remote MCP') as HTMLInputElement
  expect(urlInput.readOnly).toBe(true)
  expect(urlInput.value).toBe('https://example.test/api/agent-mcp/native')

  fireEvent.click(screen.getByRole('button', { name: 'Salin URL' }))
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://example.test/api/agent-mcp/native'))
  expect(await screen.findByRole('button', { name: 'Tersalin' })).toBeTruthy()

  // Client setup tabs: Claude Code, Antigravity, Codex.
  expect(screen.getByRole('tab', { name: 'Claude Code' })).toBeTruthy()
  expect(screen.getByText(/claude mcp add --transport http mobile/)).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: 'Antigravity' }))
  expect(await screen.findByText(/mcp_config\.json/)).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: 'Codex' }))
  expect(await screen.findByText(/codex mcp add mobile --url/)).toBeTruthy()

  // Manual OAuth client registration starts closed inside Collapsible.
  expect(screen.getByRole('button', { name: 'Opsi lanjutan: Daftarkan Client OAuth manual' })).toBeTruthy()
  expect(screen.queryByLabelText('Nama client')).toBeNull()
})

it('reveals manual OAuth client registration inside Collapsible and validates missing fields without disabling submit', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<NativeAgentAccess {...props} pendingConsent={false} />)
  expect(screen.queryByText(/Consent native/)).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Opsi lanjutan: Daftarkan Client OAuth manual' }))
  const button = screen.getByRole('button', { name: 'Daftarkan client' }) as HTMLButtonElement
  expect(button.disabled).toBe(false)
  fireEvent.click(button)
  expect(screen.getByText('Nama client wajib diisi.')).toBeTruthy()
  expect(screen.getByText('Callback URI wajib diisi.')).toBeTruthy()
  expect(fetchMock).not.toHaveBeenCalled()
})

it('rejects malformed and credential-bearing callback URLs inline before requesting registration', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<NativeAgentAccess {...props} pendingConsent={false} />)
  fireEvent.click(screen.getByRole('button', { name: 'Opsi lanjutan: Daftarkan Client OAuth manual' }))
  fireEvent.change(screen.getByLabelText('Nama client'), { target: { value: 'Fixture' } })
  fireEvent.change(screen.getByLabelText('Client ID'), { target: { value: 'fixture' } })
  fireEvent.change(screen.getByLabelText('Callback URI'), { target: { value: 'https://user:password@example.test/callback' } })
  fireEvent.click(screen.getByRole('button', { name: 'Daftarkan client' }))
  expect(screen.getByText(/Gunakan callback HTTPS atau loopback lokal yang valid/)).toBeTruthy()
  expect(fetchMock).not.toHaveBeenCalled()
})

it('registers the explicit client callback on the server-bound workspace without credentials', async () => {
  const fetchMock = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => Response.json({ id: 'client-fixture' }))
  vi.stubGlobal('fetch', fetchMock)
  render(<NativeAgentAccess {...props} />)
  fireEvent.click(screen.getByRole('button', { name: 'Opsi lanjutan: Daftarkan Client OAuth manual' }))
  fireEvent.change(screen.getByLabelText('Nama client'), { target: { value: 'Fixture client' } })
  fireEvent.change(screen.getByLabelText('Client ID'), { target: { value: 'client-fixture' } })
  fireEvent.change(screen.getByLabelText('Callback URI'), { target: { value: 'http://127.0.0.1:54321/callback' } })
  fireEvent.click(screen.getByRole('button', { name: 'Daftarkan client' }))

  expect(await screen.findByText(/Client terdaftar/)).toBeTruthy()
  expect(String(fetchMock.mock.calls[0][0])).toContain('/api/agent-mcp/native/auth/office')
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    method: 'POST',
    body: JSON.stringify({
      action: 'register',
      client: { id: 'client-fixture', name: 'Fixture client', redirectUris: ['http://127.0.0.1:54321/callback'] },
    }),
  })
})

it('discovers mcpUrl via /api/agent-mcp/native/auth/current when mcpUrl prop is omitted and handles unavailable state', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ mcpUrl: 'https://example.test/api/agent-mcp/native' })))
  const { unmount } = render(<NativeAgentAccess />)
  const input = await screen.findByLabelText('Alamat Remote MCP') as HTMLInputElement
  expect(input.value).toBe('https://example.test/api/agent-mcp/native')
  unmount()

  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
  render(<NativeAgentAccess />)
  expect(await screen.findByText('Remote MCP belum tersedia untuk workspace ini.')).toBeTruthy()
})
