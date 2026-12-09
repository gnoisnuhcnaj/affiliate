// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { AgentAiPanel } from '@/components/agent-ai-panel'

// happy-dom cancels native Web Animations with rejected promises on cleanup.
vi.mock('motion/react', async (original) => {
  const React = await import('react')
  const actual = await original<typeof import('motion/react')>()
  const cache = new Map<
    string,
    React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>
  >()
  const motion = new Proxy(
    {},
    {
      get: (_target, tag: string) => {
        if (!cache.has(tag)) {
          cache.set(
            tag,
            React.forwardRef(function MotionTestElement(props: Record<string, unknown>, ref) {
              const clean = Object.fromEntries(
                Object.entries(props).filter(
                  ([key]) =>
                    ![
                      'initial',
                      'animate',
                      'exit',
                      'transition',
                      'layout',
                      'layoutRoot',
                      'layoutId',
                      'layoutScroll',
                      'variants',
                      'custom',
                      'whileHover',
                      'whileTap',
                      'onAnimationComplete',
                    ].includes(key),
                ),
              )
              return React.createElement(tag, { ...clean, ref })
            }),
          )
        }
        return cache.get(tag)
      },
    },
  )
  return {
    ...actual,
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    useReducedMotion: () => true,
  }
})
import {
  createDefaultAgentPermissions,
  summarizeDevicePermissions,
  summarizeWebsitePermissions,
  type AgentAiProfileView,
} from '@/lib/agent-ai-contract'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AgentAiPanel Founder scoped Agent permissions & one-time URL reveal', () => {
  it('summarizes website and device permission sets accurately', () => {
    const defaults = createDefaultAgentPermissions()
    expect(summarizeWebsitePermissions(defaults)).toEqual({
      label: '5 Modul · Hanya Baca',
      tone: 'info',
    })
    expect(
      summarizeDevicePermissions(defaults, [{ id: 'd1', displayName: 'S22 milik Abang' }]),
    ).toEqual({
      label: 'Baca Status · Semua HP',
      tone: 'info',
    })
  })

  it('reveals scoped MCP URL only inside + Hubungkan Agent dialog and never inside the right-side Agent Sheet', async () => {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {}
    }

    const nowIso = new Date().toISOString()
    let profiles: AgentAiProfileView[] = [
      {
        id: 'prof-1',
        clientKind: 'antigravity',
        clientName: 'Antigravity',
        label: 'Kalibrasi Utama',
        permissions: createDefaultAgentPermissions(),
        durationValue: '30d',
        durationLabel: '30 hari',
        expiresAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ]

    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/agent-ai/profiles' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        if (body.action === 'create') {
          const created: AgentAiProfileView = {
            id: 'prof-2',
            clientKind: 'antigravity',
            clientName: 'Antigravity',
            label: 'Riset Konten',
            permissions: createDefaultAgentPermissions(),
            durationValue: '7d',
            durationLabel: '7 hari',
            expiresAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          }
          profiles = [created, ...profiles]
          return Response.json(
            {
              ok: true,
              profile: created,
              connectionUrl: 'https://affiliate.livougroup.com/api/mcp/s/ag_secret_once',
            },
            { status: 201 },
          )
        }
      }
      if (url === '/api/agent-ai/profiles') {
        return Response.json({ profiles })
      }
      if (url === '/api/agent-mcp/native/auth/current') {
        return Response.json({ grants: [], mcpUrl: 'https://affiliate.livougroup.com/api/agent-mcp/native' })
      }
      return Response.json({ connections: [] })
    })
    vi.stubGlobal('fetch', fetcher)

    render(<AgentAiPanel />)

    // Card grid renders without "Khusus Founder" or "Agent yang Terhubung" headings.
    await screen.findByText('Antigravity · Kalibrasi Utama')
    expect(screen.queryByText('Khusus Founder')).toBeNull()
    expect(screen.queryByText('Agent yang Terhubung')).toBeNull()

    // Clicking card opens right-side Sheet with itemized permissions and ZERO MCP URL input.
    fireEvent.click(
      screen.getByRole('button', { name: 'Pengaturan Agent Antigravity · Kalibrasi Utama' }),
    )
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Data Website')).toBeTruthy()
    expect(within(sheet).getByText('Computer & Mobile Phone')).toBeTruthy()
    expect(within(sheet).queryByLabelText('Alamat atau perintah koneksi Agent')).toBeNull()

    // Close Sheet via Escape, then open + Hubungkan Agent dialog and create a connection -> reveals URL once.
    fireEvent.keyDown(sheet, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '+ Hubungkan Agent' }))
    const createDialog = await screen.findByRole('dialog')
    fireEvent.click(
      within(createDialog).getByRole('button', { name: /Buat & Salin Koneksi Agent/ }),
    )

    const urlInput = (await within(createDialog).findByLabelText(
      'Alamat atau perintah koneksi Agent',
    )) as HTMLInputElement
    expect(urlInput.value).toBe('https://affiliate.livougroup.com/api/mcp/s/ag_secret_once')
  })
})
