// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
vi.mock('@/components/connect-claude-guide', () => ({
  ConnectClaudeGuide: (props: { endpoint: string }) => <p>Guide: {props.endpoint}</p>,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/agent-grant-flow', () => ({
  AgentGrantFlow: (props: { endpoint: string }) => <p>Grants: {props.endpoint}</p>,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const props = {
  workspaceId: 'office',
  pendingConsent: true,
}

it('guides the connection, lists connected agents, and keeps manual registration folded away', () => {
  render(<NativeAgentAccess {...props} />)
  expect(screen.getByText('Consent native: /api/agent-mcp/native/auth/office')).toBeTruthy()
  expect(screen.getByText('Guide: /api/agent-mcp/native/auth/office')).toBeTruthy()
  expect(screen.getByText('Grants: /api/agent-mcp/native/auth/office')).toBeTruthy()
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
