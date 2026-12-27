// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { AgentWorkspaceConsent } from '@/components/agent-workspace-consent'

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

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const authorization = { response_type: 'code', client_id: 'fixture-client', redirect_uri: 'https://callback.invalid/ignored', scope: 'devices:read', state: 'state-fixture' }
const endpoint = '/api/agent-auth/consent'

function createFetch(decisionStatus = 503, callbackUrl?: string, scope: 'devices:read' | 'devices:control' = 'devices:read') {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') return Response.json({ workspaceName: 'Workspace Fixture', devices: [{ id: 'device-a', name: 'Android Fixture' }] })
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    if (body.action === 'begin' || body.action === 'resume') return Response.json({ id: 'consent-fixture', confirmation: 'confirmation-secret-fixture', scope, expiresAt: '2026-11-17T12:00:00.000Z', client: { name: 'Fixture Client' } })
    if (body.action === 'decide') return Response.json(callbackUrl ? { callbackUrl } : { error: 'Not available' }, { status: decisionStatus })
    return Response.json({ error: 'Unknown action' }, { status: 400 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('AgentConsentFlow', () => {
  it('auto-resumes when exactly one workspace is offered and requires explicit selection when multiple workspaces exist', async () => {
    const singleFetch = createFetch()
    const { unmount } = render(<AgentWorkspaceConsent workspaces={[{ id: 'workspace-a', name: 'Workspace Fixture' }]} />)
    expect(await screen.findByText(/Izinkan Fixture Client/)).toBeTruthy()
    expect(singleFetch).toHaveBeenCalledTimes(2)
    expect(String(singleFetch.mock.calls[1][0])).toContain('/api/workspaces/workspace-a/agent-access')
    expect(JSON.parse(String(singleFetch.mock.calls[1][1]?.body))).toEqual({ action: 'resume' })
    unmount()

    const multiFetch = createFetch()
    render(<AgentWorkspaceConsent workspaces={[{ id: 'workspace-a', name: 'Workspace Fixture' }, { id: 'workspace-b', name: 'Workspace Second' }]} />)
    expect(multiFetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Workspace Second' }))
    expect(await screen.findByText(/Izinkan Fixture Client/)).toBeTruthy()
    expect(multiFetch).toHaveBeenCalledTimes(2)
    expect(String(multiFetch.mock.calls[1][0])).toContain('/api/workspaces/workspace-b/agent-access')
    expect(JSON.parse(String(multiFetch.mock.calls[1][1]?.body))).toEqual({ action: 'resume' })
    expect(window.location.search).toBe('')
  })

  it('loads details, begins one request, and renders the consent view without exposing confirmation', async () => {
    const fetchMock = createFetch()
    const { container } = render(<AgentConsentFlow endpoint={endpoint} authorization={authorization} />)

    expect(await screen.findByText(/Izinkan Fixture Client/)).toBeTruthy()
    expect(screen.getByText(/Workspace: Workspace Fixture/)).toBeTruthy()
    expect(screen.getByText('Android Fixture')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[0][0])).toContain(endpoint)
    const begin = fetchMock.mock.calls[1][1]
    expect(JSON.parse(String(begin?.body))).toEqual({ action: 'begin', authorization })
    expect(begin?.cache).not.toBe('force-cache')
    expect(container.textContent).not.toContain('confirmation-secret-fixture')
    expect(window.location.pathname).toBe('/')
  })

  it('posts an approved decision with the consent confirmation and keeps the browser on-page when the endpoint returns 503', async () => {
    const fetchMock = createFetch(503)
    render(<AgentConsentFlow endpoint={endpoint} authorization={authorization} />)
    await screen.findByText('Android Fixture')
    expect((screen.getByRole('checkbox') as HTMLElement).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    const decision = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as Record<string, unknown>
    expect(decision).toEqual({
      action: 'decide',
      consentId: 'consent-fixture',
      confirmation: 'confirmation-secret-fixture',
      decision: 'approved',
      deviceIds: ['device-a'],
      expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('')
  })

  it('posts expiresAt when approving a native control consent request', async () => {
    const callback = 'http://localhost:61111/callback?code=fixture&state=fixture'
    const fetchMock = createFetch(200, callback, 'devices:control')
    const assign = vi.fn()
    vi.stubGlobal('location', { origin: window.location.origin, assign })
    render(<AgentConsentFlow endpoint={endpoint} controlKind="native" />)
    await screen.findByText('Android Fixture')
    expect((screen.getByRole('checkbox') as HTMLElement).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('combobox', { name: 'Berlaku selama' }))
    fireEvent.click(screen.getByRole('option', { name: '24 jam' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))

    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(callback))
    const decision = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as { expiresAt?: string; deviceIds: string[] }
    expect(decision.deviceIds).toEqual(['device-a'])
    expect(decision.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('posts denial without device IDs and does not navigate after a 503 response', async () => {
    const fetchMock = createFetch(503)
    render(<AgentConsentFlow endpoint={endpoint} authorization={authorization} />)
    await screen.findByText('Android Fixture')
    fireEvent.click(screen.getByRole('button', { name: 'Tolak' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({ action: 'decide', consentId: 'consent-fixture', confirmation: 'confirmation-secret-fixture', decision: 'denied' })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('')
  })

  it('navigates to the server-issued localhost callback with a fixed port', async () => {
    const callback = 'http://localhost:43781/callback?code=fixture&state=fixture'
    createFetch(200, callback)
    const assign = vi.fn()
    vi.stubGlobal('location', { origin: window.location.origin, assign })
    render(<AgentConsentFlow endpoint={endpoint} authorization={authorization} />)
    await screen.findByText('Android Fixture')
    expect((screen.getByRole('checkbox') as HTMLElement).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))
    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(callback))
  })

  it('rejects cross-origin consent endpoints before making a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<AgentConsentFlow endpoint="https://callback.invalid/consent" authorization={authorization} />)

    expect(await screen.findByText(/Halaman izin belum bisa dimuat. Belum ada akses yang diberikan/)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/')
  })
})
