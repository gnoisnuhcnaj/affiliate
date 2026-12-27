// @vitest-environment happy-dom
import type React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AccountDetailSheet } from '@/components/account-detail-sheet'
import { AccountFormDialog } from '@/components/account-form-dialog'
import { AccountHistoryDialog } from '@/components/account-history-dialog'
import { AccountRegistryPanel } from '@/components/account-registry-panel'
import { AgentAiPanel } from '@/components/agent-ai-panel'
import { clearCurrentUserCache } from '@/hooks/use-current-user'
import type { AccountView } from '@/lib/api-accounts'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}))

vi.mock('next/image', () => ({
  default: ({ alt }: { alt?: string }) => <span role="img" aria-label={alt || undefined} />,
}))

vi.mock('@/components/mobile-navigation', () => ({
  MobileNavigationTitle: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('@/components/reui/data-grid/data-grid-scroll-area', () => ({
  DataGridScrollArea: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock('@/components/reui/data-grid/data-grid-table-virtual', async (original) => {
  const ReactRuntime = await import('react')
  const { elementScroll, observeElementOffset, observeElementRect } = await import(
    '@tanstack/react-virtual'
  )
  const actual = await original<
    typeof import('@/components/reui/data-grid/data-grid-table-virtual')
  >()
  return {
    ...actual,
    DataGridTableVirtual: (
      props: React.ComponentProps<typeof actual.DataGridTableVirtual>,
    ) =>
      ReactRuntime.createElement(actual.DataGridTableVirtual, {
        ...props,
        virtualizerOptions: {
          observeElementRect,
          observeElementOffset,
          scrollToFn: elementScroll,
          ...props.virtualizerOptions,
          enabled: false,
        },
      }),
  }
})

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
  clearCurrentUserCache()
  vi.unstubAllGlobals()
})

function ensureRadixDomPolyfills() {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {}
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {}
  }
}

function makeAccount(
  overrides: Partial<AccountView> & { id: string; platform: string; username: string },
): AccountView {
  return {
    email: 'akun@livougroup.com',
    persona: null,
    pic: 'Rina',
    picMemberId: 'member-rina',
    hasPassword: true,
    dailyLimit: null,
    handledBy: 'human',
    status: 'active',
    archivedAt: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    automateToolStatus: 'unknown',
    automateToolAccountId: null,
    automateTool: 'postnify',
    bufferConnectionId: null,
    bufferOrganizationName: null,
    automateToolCheckedAt: null,
    commissionVerified: 'unknown',
    ktpName: null,
    ktpNumber: null,
    tiktokCartStatus: 'unreviewed',
    tiktokCartReviewedAt: null,
    deviceSlot: null,
    ...overrides,
  }
}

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
    // The phone comes with its own guide; website data keeps its safe defaults behind one button.
    fireEvent.click(await within(createDialog).findByRole('button', { name: /Membaca data website/ }))
    expect(within(createDialog).queryByLabelText('Akses Overview')).toBeNull()
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Atur izin' }))
    expect(await within(createDialog).findByLabelText('Akses Overview')).toBeTruthy()
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Buat dan salin' }))

    const urlInput = (await within(createDialog).findByLabelText(
      'Alamat atau perintah koneksi Agent',
    )) as HTMLInputElement
    expect(urlInput.value).toBe('https://affiliate.livougroup.com/api/mcp/s/ag_secret_once')
  })
})

describe('Account Vault — Platform Switcher, 1-click IG Cross-post & TikTok Cart labels', () => {
  it('renders ordered platform switcher pills when a username has >=2 platforms and switches in 1 click', async () => {
    ensureRadixDomPolyfills()
    const accThreads = makeAccount({ id: 'acc-th', platform: 'threads', username: '@sliceoflivou' })
    const accFacebook = makeAccount({ id: 'acc-fb', platform: 'facebook', username: 'sliceoflivou' })
    const accShopee = makeAccount({ id: 'acc-sp', platform: 'shopee', username: 'sliceoflivou' })
    const accTikTok = makeAccount({
      id: 'acc-tt',
      platform: 'tiktok',
      username: 'SliceOfLivou',
      tiktokCartStatus: 'not_ready',
    })
    const accInstagram = makeAccount({ id: 'acc-ig', platform: 'instagram', username: '@sliceoflivou' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/history')) return Response.json({ history: [] })
        if (url.includes('/api/options')) return Response.json({ members: [] })
        if (url.includes('/api/accounts/cross-post')) return Response.json({ prefs: {} })
        return Response.json({})
      }),
    )

    const onSelectAccount = vi.fn()
    const { rerender } = render(
      <AccountDetailSheet
        account={accTikTok}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        siblingAccounts={[accThreads, accFacebook, accShopee, accTikTok, accInstagram]}
        onSelectAccount={onSelectAccount}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    const switcher = within(sheet).getByRole('tablist', {
      name: 'Pindah platform untuk username ini',
    })
    const tabValues = within(switcher)
      .getAllByRole('tab')
      .map((tab) => tab.getAttribute('data-tabs-value'))
    expect(tabValues).toEqual(['acc-ig', 'acc-tt', 'acc-sp', 'acc-fb', 'acc-th'])

    for (const label of ['Instagram', 'TikTok', 'Shopee', 'Facebook', 'Threads']) {
      expect(within(switcher).getByRole('tab', { name: label })).toBeTruthy()
    }

    fireEvent.click(within(switcher).getByRole('tab', { name: 'Instagram' }))
    expect(onSelectAccount).toHaveBeenCalledWith(accInstagram)

    // Single-platform username hides the switcher strip cleanly.
    rerender(
      <AccountDetailSheet
        account={accTikTok}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        siblingAccounts={[accTikTok]}
        onSelectAccount={onSelectAccount}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    expect(
      within(sheet).queryByRole('tablist', { name: 'Pindah platform untuk username ini' }),
    ).toBeNull()
  })

  it('shows Cross-post section on Instagram, Facebook & Threads with individual Facebook/Threads switches (no master switch), Skeleton & Coba lagi alert', async () => {
    ensureRadixDomPolyfills()
    const accFacebook = makeAccount({ id: 'acc-fb', platform: 'facebook', username: '@sliceoflivou' })
    const accThreads = makeAccount({ id: 'acc-th', platform: 'threads', username: '@sliceoflivou' })
    const accTikTok = makeAccount({ id: 'acc-tt', platform: 'tiktok', username: '@sliceoflivou' })

    const postBodies: Array<Record<string, unknown>> = []
    const pendingFirstGet: { resolve?: (value: Response) => void } = {}
    let getCount = 0

    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/history')) return Response.json({ history: [] })
      if (url.includes('/api/options')) return Response.json({ members: [] })
      if (url === '/api/accounts/cross-post' && init?.method === 'POST') {
        postBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>)
        return Response.json({ ok: true })
      }
      if (url === '/api/accounts/cross-post') {
        getCount += 1
        if (getCount === 1) {
          return new Promise<Response>((resolve) => {
            pendingFirstGet.resolve = resolve
          })
        }
        return Response.json({
          prefs: {
            sliceoflivou: { instagramToFacebook: false, instagramToThreads: false },
          },
        })
      }
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetcher)

    const onCrossPostUpdated = vi.fn()
    const { rerender } = render(
      <AccountDetailSheet
        account={accFacebook}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onCrossPostUpdated={onCrossPostUpdated}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Cross-post Otomatis dari Instagram')).toBeTruthy()
    // Master switch row is completely removed.
    expect(within(sheet).queryByText('Auto-post IG ke Facebook & Threads')).toBeNull()
    expect(
      within(sheet).queryByRole('switch', { name: 'Auto-post IG ke Facebook & Threads' }),
    ).toBeNull()
    // Skeletons render for Facebook & Threads while initial cross-post fetch is pending.
    expect(
      within(sheet).getByLabelText('Memuat pengaturan cross-post ke Facebook'),
    ).toBeTruthy()
    expect(
      within(sheet).getByLabelText('Memuat pengaturan cross-post ke Threads'),
    ).toBeTruthy()

    // Failing GET renders destructive Alert with Coba lagi button.
    pendingFirstGet.resolve?.(
      Response.json({ error: 'Gagal baca cross-post sementara' }, { status: 500 }),
    )
    const alert = await within(sheet).findByRole('alert')
    expect(alert.textContent).toContain('Gagal baca cross-post sementara')

    // Clicking Coba lagi reloads and enables Facebook & Threads switches (still no master switch).
    fireEvent.click(within(alert).getByRole('button', { name: 'Coba lagi' }))
    await waitFor(() => expect(within(sheet).queryByRole('alert')).toBeNull())

    expect(
      within(sheet).queryByRole('switch', { name: 'Auto-post IG ke Facebook & Threads' }),
    ).toBeNull()

    const fbSwitch = (await within(sheet).findByRole('switch', {
      name: 'Auto cross-post ke Facebook',
    })) as HTMLButtonElement
    const threadsSwitch = within(sheet).getByRole('switch', {
      name: 'Auto cross-post ke Threads',
    }) as HTMLButtonElement

    await waitFor(() => expect(fbSwitch.disabled).toBe(false))
    expect(fbSwitch.getAttribute('aria-checked')).toBe('false')
    expect(threadsSwitch.getAttribute('aria-checked')).toBe('false')

    // Toggle Facebook ON independently.
    fireEvent.click(fbSwitch)
    await waitFor(() => expect(postBodies).toHaveLength(1))
    expect(postBodies[0]).toEqual({
      identity: 'sliceoflivou',
      instagramToFacebook: true,
      instagramToThreads: false,
    })
    expect(onCrossPostUpdated).toHaveBeenCalledWith('sliceoflivou', {
      instagramToFacebook: true,
      instagramToThreads: false,
    })
    expect(fbSwitch.getAttribute('aria-checked')).toBe('true')
    expect(threadsSwitch.getAttribute('aria-checked')).toBe('false')

    // Toggle Threads ON while keeping Facebook active.
    fireEvent.click(threadsSwitch)
    await waitFor(() => expect(postBodies).toHaveLength(2))
    expect(postBodies[1]).toEqual({
      identity: 'sliceoflivou',
      instagramToFacebook: true,
      instagramToThreads: true,
    })
    expect(onCrossPostUpdated).toHaveBeenLastCalledWith('sliceoflivou', {
      instagramToFacebook: true,
      instagramToThreads: true,
    })
    expect(fbSwitch.getAttribute('aria-checked')).toBe('true')
    expect(threadsSwitch.getAttribute('aria-checked')).toBe('true')

    // Toggle Facebook OFF while keeping Threads active.
    fireEvent.click(fbSwitch)
    await waitFor(() => expect(postBodies).toHaveLength(3))
    expect(postBodies[2]).toEqual({
      identity: 'sliceoflivou',
      instagramToFacebook: false,
      instagramToThreads: true,
    })
    expect(fbSwitch.getAttribute('aria-checked')).toBe('false')
    expect(threadsSwitch.getAttribute('aria-checked')).toBe('true')

    // Threads sheet also shows Cross-post section; TikTok hides it.
    rerender(
      <AccountDetailSheet
        account={accThreads}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onCrossPostUpdated={onCrossPostUpdated}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    expect(within(sheet).getByText('Cross-post Otomatis dari Instagram')).toBeTruthy()

    rerender(
      <AccountDetailSheet
        account={accTikTok}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onCrossPostUpdated={onCrossPostUpdated}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    expect(within(sheet).queryByText('Cross-post Otomatis dari Instagram')).toBeNull()
  })

  it('uses 2-state Aktif / Tidak Aktif labels and helper texts in sheet & form dialog', async () => {
    ensureRadixDomPolyfills()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/history')) return Response.json({ history: [] })
        if (url.includes('/api/options')) return Response.json({ members: [] })
        return Response.json({})
      }),
    )

    const ttNotReady = makeAccount({
      id: 'acc-tt-1',
      platform: 'tiktok',
      username: '@uploadonly',
      tiktokCartStatus: 'not_ready',
    })

    const { rerender, unmount } = render(
      <AccountDetailSheet
        account={ttNotReady}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    const cartTabs = within(sheet).getByRole('tablist', { name: 'Status keranjang' })
    expect(within(cartTabs).getAllByRole('tab')).toHaveLength(2)
    expect(within(cartTabs).getByRole('tab', { name: 'Aktif' }).getAttribute('aria-selected')).toBe(
      'false',
    )
    expect(
      within(cartTabs).getByRole('tab', { name: 'Tidak Aktif' }).getAttribute('aria-selected'),
    ).toBe('true')
    expect(within(cartTabs).queryByRole('tab', { name: 'Belum Cek' })).toBeNull()
    expect(within(cartTabs).queryByRole('tab', { name: 'Upload Saja' })).toBeNull()
    expect(
      within(sheet).getByText(
        'Keranjang tidak aktif. Konten hanya di-upload organik dan tidak masuk suggestion atau jadwal Keranjang TikTok.',
      ),
    ).toBeTruthy()

    rerender(
      <AccountDetailSheet
        account={{ ...ttNotReady, tiktokCartStatus: 'ready' }}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    expect(within(cartTabs).getByRole('tab', { name: 'Aktif' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(
      within(sheet).getByText(
        'Keranjang aktif. Unggahan organik masuk antrean Keranjang TikTok untuk dijadwalkan beberapa hari kemudian.',
      ),
    ).toBeTruthy()

    // Legacy `unreviewed` value also maps cleanly to `Tidak Aktif`.
    rerender(
      <AccountDetailSheet
        account={{ ...ttNotReady, tiktokCartStatus: 'unreviewed' }}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    expect(
      within(cartTabs).getByRole('tab', { name: 'Tidak Aktif' }).getAttribute('aria-selected'),
    ).toBe('true')

    // Read-only Tidak Aktif uses calm tone (never red text-destructive).
    rerender(
      <AccountDetailSheet
        account={ttNotReady}
        open
        onOpenChange={vi.fn()}
        canEdit={false}
        canManage={false}
        canManageDevices={false}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    const readonlyInactive = within(sheet).getByText('Tidak Aktif')
    expect(readonlyInactive.className).not.toContain('text-destructive')
    unmount()

    // Instagram & Facebook also show standalone Keranjang section without requiring Komisi / KTP.
    const igAccount = makeAccount({
      id: 'acc-ig-cart',
      platform: 'instagram',
      username: '@igshop',
      tiktokCartStatus: 'ready',
    })
    const igRendered = render(
      <AccountDetailSheet
        account={igAccount}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage={false}
        canManageDevices={false}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )
    const igSheet = await screen.findByRole('dialog')
    const igCartTabs = within(igSheet).getByRole('tablist', { name: 'Status keranjang' })
    expect(
      within(igCartTabs).getByRole('tab', { name: 'Aktif' }).getAttribute('aria-selected'),
    ).toBe('true')
    expect(within(igSheet).queryByText('Verifikasi Komisi')).toBeNull()
    expect(within(igSheet).queryByText('Komisi & Identitas KTP')).toBeNull()
    igRendered.unmount()

    // AccountFormDialog cart select exposes only the 2 binary labels across cart-capable platforms.
    render(
      <AccountFormDialog
        account={ttNotReady}
        accounts={[ttNotReady]}
        open
        onOpenChange={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('combobox', { name: 'Status Keranjang' }))
    expect(screen.getByRole('option', { name: 'Aktif' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Tidak Aktif' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Belum Cek' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Upload Saja' })).toBeNull()
  })

  it('shows cross-post & TikTok cart badges in AccountRegistryPanel and updates immediately after 1-click toggle', async () => {
    ensureRadixDomPolyfills()
    const liveCrossPostPrefs: Record<
      string,
      { instagramToFacebook: boolean; instagramToThreads: boolean }
    > = {
      alpha: { instagramToFacebook: true, instagramToThreads: true },
      beta: { instagramToFacebook: true, instagramToThreads: false },
      gamma: { instagramToFacebook: false, instagramToThreads: true },
    }

    const accounts: AccountView[] = [
      makeAccount({ id: 'a-ig', platform: 'instagram', username: '@alpha' }),
      makeAccount({ id: 'a-fb', platform: 'facebook', username: '@alpha' }),
      makeAccount({ id: 'a-th', platform: 'threads', username: '@alpha' }),
      makeAccount({
        id: 'a-tt',
        platform: 'tiktok',
        username: '@alpha',
        tiktokCartStatus: 'ready',
      }),
      makeAccount({ id: 'b-ig', platform: 'instagram', username: '@beta' }),
      makeAccount({
        id: 'b-tt',
        platform: 'tiktok',
        username: '@beta',
        tiktokCartStatus: 'not_ready',
      }),
      makeAccount({ id: 'g-ig', platform: 'instagram', username: '@gamma' }),
      makeAccount({
        id: 'g-tt',
        platform: 'tiktok',
        username: '@gamma',
        tiktokCartStatus: 'unreviewed',
      }),
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url === '/api/auth/identity') {
          return Response.json({
            member: {
              id: 'member-founder',
              name: 'Founder',
              type: 'human',
              username: 'founder',
              role: 'admin',
              accountLevel: 'founder',
              allowedPages: null,
              pagePermissions: null,
              canManageDeviceConnections: true,
            },
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({ prefs: { deviceAliases: {} } })
        }
        if (url === '/api/accounts/cross-post' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}')) as {
            identity: string
            instagramToFacebook: boolean
            instagramToThreads: boolean
          }
          if (!body.instagramToFacebook && !body.instagramToThreads) {
            delete liveCrossPostPrefs[body.identity]
          } else {
            liveCrossPostPrefs[body.identity] = {
              instagramToFacebook: body.instagramToFacebook,
              instagramToThreads: body.instagramToThreads,
            }
          }
          return Response.json({ ok: true })
        }
        if (url === '/api/accounts/cross-post') {
          return Response.json({ prefs: { ...liveCrossPostPrefs } })
        }
        if (url.includes('/history')) return Response.json({ history: [] })
        if (url.includes('/api/options')) return Response.json({ members: [] })
        return Response.json({ accounts })
      }),
    )

    render(
      <AccountRegistryPanel
        initialAccounts={accounts}
        initialCrossPostPrefs={{ ...liveCrossPostPrefs }}
      />,
    )

    await screen.findByRole('button', { name: '+ Account' })

    // Switch from default `Per Akun` Kartu Vault view to `Tabel` view for table-specific assertions.
    fireEvent.click(screen.getByRole('tab', { name: 'Tabel' }))

    // Cross-post badges across Instagram, Facebook & Threads rows.
    const alphaBadge = screen.getByText('Auto → FB & Threads')
    expect(alphaBadge).toBeTruthy()
    expect(screen.getByText('Auto → FB')).toBeTruthy()
    expect(screen.getByText('Auto → Threads')).toBeTruthy()
    expect(screen.getAllByText('Auto dari IG')).toHaveLength(2)

    // Keranjang column shows 2 states: Aktif (green) and calm Tidak Aktif (never destructive).
    expect(screen.getByText('Aktif').className).toContain('text-success')
    const inactiveCells = screen.getAllByText('Tidak Aktif')
    expect(inactiveCells.length).toBeGreaterThanOrEqual(2)
    expect(inactiveCells.every((cell) => !cell.className.includes('text-destructive'))).toBe(true)

    // Open @alpha Instagram row -> toggle Facebook & Threads switches OFF -> table updates immediately.
    fireEvent.click(alphaBadge)
    const sheet = await screen.findByRole('dialog')
    expect(
      within(sheet).queryByRole('switch', { name: 'Auto-post IG ke Facebook & Threads' }),
    ).toBeNull()

    const fbSwitch = (await within(sheet).findByRole('switch', {
      name: 'Auto cross-post ke Facebook',
    })) as HTMLButtonElement
    const threadsSwitch = within(sheet).getByRole('switch', {
      name: 'Auto cross-post ke Threads',
    }) as HTMLButtonElement
    await waitFor(() => expect(fbSwitch.disabled).toBe(false))
    expect(fbSwitch.getAttribute('aria-checked')).toBe('true')
    expect(threadsSwitch.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(fbSwitch)
    await waitFor(() => {
      expect(screen.queryByText('Auto → FB & Threads')).toBeNull()
      expect(screen.getAllByText('Auto dari IG')).toHaveLength(1)
    })

    fireEvent.click(threadsSwitch)
    await waitFor(() => {
      expect(screen.queryByText('Auto dari IG')).toBeNull()
    })
  })
})

describe('AccountDetailSheet — Inline Devices & Combo Picker', () => {
  it('renders available phones + Combo 1/2 occupancy and assigns an unbound account directly', async () => {
    ensureRadixDomPolyfills()
    const nowIso = new Date().toISOString()
    const staleIso = new Date(Date.now() - 10 * 60_000).toISOString()
    const slotPostBodies: Array<Record<string, unknown>> = []

    const accInstagram = makeAccount({
      id: 'acc-ig-unbound',
      platform: 'instagram',
      username: '@sliceoflivou',
      deviceSlot: null,
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('/history')) return Response.json({ history: [] })
        if (url.includes('/api/options')) return Response.json({ members: [] })
        if (url === '/api/accounts/cross-post') return Response.json({ prefs: {} })
        if (url === '/api/internal-inventory/connections') {
          return Response.json({
            connections: [
              {
                id: 'bridge-1',
                name: 'PC Studio 1',
                revokedAt: null,
                devices: [
                  { id: 'dev-offline', name: 'Redmi Note 13', state: 'offline', lastSeenAt: staleIso },
                  { id: 'dev-online', name: 'SM-S901E', state: 'device', lastSeenAt: nowIso },
                  { id: 'dev-hidden', name: 'Hidden Phone', state: 'device', lastSeenAt: nowIso },
                ],
              },
              {
                id: 'bridge-revoked',
                name: 'PC Lama',
                revokedAt: staleIso,
                devices: [
                  { id: 'dev-revoked', name: 'Revoked Phone', state: 'device', lastSeenAt: nowIso },
                ],
              },
            ],
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({
            prefs: {
              hiddenDeviceIds: ['dev-hidden'],
              deviceAliases: { 'dev-online': 'S22 Studio', 'dev-offline': 'Redmi Gudang' },
            },
          })
        }
        if (url === '/api/internal-inventory/device-slots' && init?.method === 'POST') {
          slotPostBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>)
          return Response.json({ ok: true })
        }
        if (url === '/api/internal-inventory/device-slots') {
          return Response.json({
            maxSlotsPerDevice: 2,
            platformSlotsByDevice: {
              'dev-online': [
                {
                  deviceId: 'dev-online',
                  deviceName: 'SM-S901E',
                  deviceState: 'device',
                  deviceLastSeenAt: nowIso,
                  bridgeId: 'bridge-1',
                  bridgeName: 'PC Studio 1',
                  bridgeRevoked: false,
                  platform: 'instagram',
                  slotNumber: 1,
                  accountId: 'acc-ig-other',
                  accountUsername: 'othercreator',
                  accountPersona: null,
                  sessionStatus: 'verified',
                  detectedHandle: '@othercreator',
                  statusMessage: null,
                  verifiedAt: nowIso,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
              ],
            },
            slotsByDevice: {
              'dev-offline': [
                {
                  deviceId: 'dev-offline',
                  deviceName: 'Redmi Note 13',
                  deviceState: 'offline',
                  deviceLastSeenAt: staleIso,
                  bridgeId: 'bridge-1',
                  bridgeName: 'PC Studio 1',
                  bridgeRevoked: false,
                  identityUsername: 'legacyuser',
                  slotNumber: 2,
                  platforms: ['instagram', 'tiktok'],
                  accountIds: ['acc-legacy-ig'],
                  createdAt: staleIso,
                  updatedAt: staleIso,
                },
              ],
            },
          })
        }
        return Response.json({})
      }),
    )

    const onChanged = vi.fn()
    render(
      <AccountDetailSheet
        account={accInstagram}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onChanged={onChanged}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    const trigger = within(sheet).getByRole('button', {
      name: 'Pilih perangkat Mobile Phone & Combo',
    })
    expect(trigger.textContent).toContain('Belum tertaut di Mobile Phone')
    expect(trigger.textContent).toContain('Not connected')

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })

    // Hidden and revoked devices must not appear; online device appears before offline device.
    const occupiedCombo1 = await screen.findByRole('menuitem', {
      name: /S22 Studio Combo 1 — Terisi @othercreator/,
    })
    const freeCombo2 = screen.getByRole('menuitem', {
      name: /S22 Studio Combo 2 — Kosong/,
    })
    const legacyOccupiedCombo2 = screen.getByRole('menuitem', {
      name: /Redmi Gudang Combo 2 — Terisi @legacyuser/,
    })

    expect(screen.queryByText('Hidden Phone')).toBeNull()
    expect(screen.queryByText('Revoked Phone')).toBeNull()
    expect(occupiedCombo1.getAttribute('aria-disabled')).toBe('true')
    expect(legacyOccupiedCombo2.getAttribute('aria-disabled')).toBe('true')
    expect(freeCombo2.getAttribute('aria-disabled')).toBeNull()

    // Online phone is ordered before offline phone.
    const allItems = screen.getAllByRole('menuitem')
    expect(allItems.indexOf(freeCombo2)).toBeLessThan(allItems.indexOf(legacyOccupiedCombo2))

    // Unbound account has no "Lepas dari perangkat" footer item.
    expect(screen.queryByRole('menuitem', { name: 'Lepas dari perangkat' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Kelola di tab Devices' })).toBeTruthy()

    // Click free Combo 2 -> assigns directly via assign_platform_account & calls onChanged.
    fireEvent.click(freeCombo2)

    await waitFor(() => expect(slotPostBodies).toHaveLength(1))
    expect(slotPostBodies[0]).toEqual({
      action: 'assign_platform_account',
      deviceId: 'dev-online',
      accountId: 'acc-ig-unbound',
      slotNumber: 2,
    })
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('unassigns first then assigns when moving to a different phone, and unassigns on Lepas dari perangkat', async () => {
    ensureRadixDomPolyfills()
    const nowIso = new Date().toISOString()
    const slotPostBodies: Array<Record<string, unknown>> = []

    const accBound = makeAccount({
      id: 'acc-tt-bound',
      platform: 'tiktok',
      username: '@sliceoflivou',
      deviceSlot: {
        deviceId: 'dev-a',
        deviceName: 'SM-S901E',
        deviceState: 'device',
        deviceLastSeenAt: nowIso,
        bridgeId: 'bridge-1',
        bridgeName: 'PC Studio 1',
        slotNumber: 1,
        platform: 'tiktok',
        sessionStatus: 'verified',
      },
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('/history')) return Response.json({ history: [] })
        if (url.includes('/api/options')) return Response.json({ members: [] })
        if (url === '/api/internal-inventory/connections') {
          return Response.json({
            connections: [
              {
                id: 'bridge-1',
                name: 'PC Studio 1',
                revokedAt: null,
                devices: [
                  { id: 'dev-a', name: 'SM-S901E', state: 'device', lastSeenAt: nowIso },
                  { id: 'dev-b', name: 'SM-A546E', state: 'device', lastSeenAt: nowIso },
                ],
              },
            ],
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({
            prefs: {
              hiddenDeviceIds: [],
              deviceAliases: { 'dev-a': 'Galaxy A', 'dev-b': 'Galaxy B' },
            },
          })
        }
        if (url === '/api/internal-inventory/device-slots' && init?.method === 'POST') {
          slotPostBodies.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>)
          return Response.json({ ok: true })
        }
        if (url === '/api/internal-inventory/device-slots') {
          return Response.json({
            maxSlotsPerDevice: 2,
            platformSlotsByDevice: {
              'dev-a': [
                {
                  deviceId: 'dev-a',
                  deviceName: 'SM-S901E',
                  deviceState: 'device',
                  deviceLastSeenAt: nowIso,
                  bridgeId: 'bridge-1',
                  bridgeName: 'PC Studio 1',
                  bridgeRevoked: false,
                  platform: 'tiktok',
                  slotNumber: 1,
                  accountId: 'acc-tt-bound',
                  accountUsername: '@sliceoflivou',
                  accountPersona: null,
                  sessionStatus: 'verified',
                  detectedHandle: '@sliceoflivou',
                  statusMessage: null,
                  verifiedAt: nowIso,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
              ],
            },
            slotsByDevice: {},
          })
        }
        return Response.json({})
      }),
    )

    const onChanged = vi.fn()
    const onOpenChange = vi.fn()
    const onJumpToDevice = vi.fn()
    render(
      <AccountDetailSheet
        account={accBound}
        open
        onOpenChange={onOpenChange}
        canEdit
        canManage
        canManageDevices
        onChanged={onChanged}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={onJumpToDevice}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    const trigger = within(sheet).getByRole('button', {
      name: 'Pilih perangkat Mobile Phone & Combo',
    })
    await waitFor(() => expect(trigger.textContent).toContain('Galaxy A · Combo 1'))
    expect(trigger.textContent).toContain('Connected')

    // Open dropdown -> current slot shows Sedang dipakai and clicking it is a no-op.
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const currentItem = await screen.findByRole('menuitem', {
      name: /Galaxy A Combo 1 — Sedang dipakai/,
    })
    fireEvent.click(currentItem)
    expect(slotPostBodies).toHaveLength(0)

    // Re-open dropdown -> switch Combo 1 -> Combo 2 on the SAME phone -> single assign call only.
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const samePhoneCombo2 = await screen.findByRole('menuitem', {
      name: /Galaxy A Combo 2 — Kosong/,
    })
    fireEvent.click(samePhoneCombo2)

    await waitFor(() => expect(slotPostBodies).toHaveLength(1))
    expect(slotPostBodies[0]).toEqual({
      action: 'assign_platform_account',
      deviceId: 'dev-a',
      accountId: 'acc-tt-bound',
      slotNumber: 2,
    })
    expect(onChanged).toHaveBeenCalledTimes(1)

    // Re-open dropdown -> click Galaxy B Combo 2 -> unassign first, then assign.
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const targetOtherPhone = await screen.findByRole('menuitem', {
      name: /Galaxy B Combo 2 — Kosong/,
    })
    fireEvent.click(targetOtherPhone)

    await waitFor(() => expect(slotPostBodies).toHaveLength(3))
    expect(slotPostBodies[1]).toEqual({
      action: 'unassign_platform_account',
      accountId: 'acc-tt-bound',
    })
    expect(slotPostBodies[2]).toEqual({
      action: 'assign_platform_account',
      deviceId: 'dev-b',
      accountId: 'acc-tt-bound',
      slotNumber: 2,
    })
    expect(onChanged).toHaveBeenCalledTimes(2)

    // Re-open dropdown -> click "Lepas dari perangkat" -> calls unassign_platform_account & onChanged.
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const unassignItem = await screen.findByRole('menuitem', { name: 'Lepas dari perangkat' })
    fireEvent.click(unassignItem)

    await waitFor(() => expect(slotPostBodies).toHaveLength(4))
    expect(slotPostBodies[3]).toEqual({
      action: 'unassign_platform_account',
      accountId: 'acc-tt-bound',
    })
    expect(onChanged).toHaveBeenCalledTimes(3)

    // Re-open dropdown -> click "Kelola di tab Devices" -> closes sheet & jumps to bound device.
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Kelola di tab Devices' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onJumpToDevice).toHaveBeenCalledWith('dev-a')
  })

  it('keeps Threads and read-only states non-interactive and handles 503 connections resiliently', async () => {
    ensureRadixDomPolyfills()
    const accThreads = makeAccount({
      id: 'acc-th-ro',
      platform: 'threads',
      username: '@sliceoflivou',
      deviceSlot: null,
    })
    const accShopee = makeAccount({
      id: 'acc-sp-err',
      platform: 'shopee',
      username: '@sliceoflivou',
      deviceSlot: null,
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/history')) return Response.json({ history: [] })
        if (url.includes('/api/options')) return Response.json({ members: [] })
        if (url === '/api/accounts/cross-post') return Response.json({ prefs: {} })
        if (url === '/api/internal-inventory/connections') {
          return Response.json({ error: 'Service unavailable' }, { status: 503 })
        }
        return Response.json({}, { status: 503 })
      }),
    )

    const { rerender } = render(
      <AccountDetailSheet
        account={accThreads}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Server Auto Comment')).toBeTruthy()
    expect(
      within(sheet).queryByRole('button', { name: 'Pilih perangkat Mobile Phone & Combo' }),
    ).toBeNull()

    // Shopee with 503 connections renders interactive menu cleanly with error + Coba lagi (no crash).
    rerender(
      <AccountDetailSheet
        account={accShopee}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const trigger = within(sheet).getByRole('button', {
      name: 'Pilih perangkat Mobile Phone & Combo',
    })
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    expect(
      await screen.findByText('Koneksi perangkat sementara tidak tersedia.'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeTruthy()
  })
})

describe('Account Vault Cards — Per Akun default view, inline toggles & view switcher', () => {
  it('renders Kartu Vault by default with ultra-clean @username header, 5 platforms in exact order, 4 pure columns, and view switcher pills', async () => {
    ensureRadixDomPolyfills()
    const nowIso = new Date().toISOString()
    const accounts: AccountView[] = [
      makeAccount({
        id: 'sl-ig',
        platform: 'instagram',
        username: 'sliceoflivou',
        pic: 'Rina',
        persona: 'Beauty & Daily',
        hasPassword: true,
        deviceSlot: {
          deviceId: 'dev-1',
          deviceName: 'SM-S901E',
          deviceState: 'device',
          deviceLastSeenAt: nowIso,
          bridgeId: 'br-1',
          bridgeName: 'Studio 1',
          slotNumber: 1,
          sessionStatus: 'verified',
        },
      }),
      makeAccount({
        id: 'sl-fb',
        platform: 'facebook',
        username: '@sliceoflivou',
        pic: 'Rina',
        persona: 'Beauty & Daily',
        hasPassword: true,
        deviceSlot: null,
      }),
      makeAccount({
        id: 'sl-th',
        platform: 'threads',
        username: '@sliceoflivou',
        pic: 'Rina',
        hasPassword: false,
        deviceSlot: null,
      }),
      makeAccount({
        id: 'sl-tt',
        platform: 'tiktok',
        username: '@sliceoflivou',
        pic: 'Rina',
        hasPassword: true,
        commissionVerified: 'verified',
        tiktokCartStatus: 'ready',
        deviceSlot: {
          deviceId: 'dev-1',
          deviceName: 'SM-S901E',
          deviceState: 'device',
          deviceLastSeenAt: nowIso,
          bridgeId: 'br-1',
          bridgeName: 'Studio 1',
          slotNumber: 1,
          sessionStatus: 'verified',
        },
      }),
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === '/api/auth/identity') {
          return Response.json({
            member: {
              id: 'member-founder',
              name: 'Founder',
              type: 'human',
              username: 'founder',
              role: 'admin',
              accountLevel: 'founder',
              allowedPages: null,
              pagePermissions: null,
              canManageDeviceConnections: true,
            },
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({ prefs: { deviceAliases: { 'dev-1': 'S22 Studio' } } })
        }
        if (url === '/api/accounts/cross-post') {
          return Response.json({
            prefs: { sliceoflivou: { instagramToFacebook: true, instagramToThreads: false } },
          })
        }
        return Response.json({ accounts })
      }),
    )

    const { container } = render(
      <AccountRegistryPanel
        initialAccounts={accounts}
        initialCrossPostPrefs={{
          sliceoflivou: { instagramToFacebook: true, instagramToThreads: false },
        }}
      />,
    )

    await screen.findByRole('button', { name: '+ Account' })

    // View switcher pills beside `Account` heading: `Per Akun` is active by default, `Tabel` is inactive.
    const viewSwitcher = screen.getByRole('tablist', { name: 'Tampilan Account' })
    const perAkunTab = within(viewSwitcher).getByRole('tab', { name: 'Per Akun' })
    const tabelTab = within(viewSwitcher).getByRole('tab', { name: 'Tabel' })
    expect(perAkunTab.getAttribute('aria-selected')).toBe('true')
    expect(tabelTab.getAttribute('aria-selected')).toBe('false')

    // Ultra-clean card header: ONLY large `@username`, NO PIC / persona / Auto IG pill in header.
    const card = container.querySelector('[data-vault-card="sliceoflivou"]') as HTMLElement
    expect(card).toBeTruthy()
    const header = card.querySelector('[data-slot="card-header"]') as HTMLElement
    expect(header.textContent?.trim()).toBe('@sliceoflivou')
    expect(within(header).queryByText('Rina')).toBeNull()
    expect(within(header).queryByText('Beauty & Daily')).toBeNull()
    expect(within(header).queryByText(/Auto IG/i)).toBeNull()

    // 4 pure independent column headers in exact order (never "Keranjang / Auto").
    const columnHeaderRow = card.querySelector('[data-vault-columns]') as HTMLElement
    expect(columnHeaderRow).toBeTruthy()
    const columnLabels = Array.from(columnHeaderRow.children).map((el) => el.textContent?.trim())
    expect(columnLabels).toEqual(['Platform', 'Komisi', 'Keranjang', 'Devices'])
    expect(within(card).queryByText(/Keranjang \/ Auto/i)).toBeNull()

    // All 5 platforms rendered in exact order: Instagram, Facebook, Threads, TikTok, Shopee.
    const rowOrder = Array.from(card.querySelectorAll('[data-platform-row]')).map((el) =>
      el.getAttribute('data-platform-row'),
    )
    expect(rowOrder).toEqual(['instagram', 'facebook', 'threads', 'tiktok', 'shopee'])

    // Devices column: alias + C1 for live phone, Hermes for Threads without slot, Not connected for FB.
    await waitFor(() => expect(within(card).getAllByText('S22 Studio').length).toBe(2))
    const threadsRow = card.querySelector('[data-platform-row="threads"]') as HTMLElement
    expect(within(threadsRow).getByText('Server Auto Comment')).toBeTruthy()
    expect(within(threadsRow).getByText('Hermes')).toBeTruthy()
    const fbRow = card.querySelector('[data-platform-row="facebook"]') as HTMLElement
    expect(within(fbRow).getByText('Not connected')).toBeTruthy()

    // Unregistered Shopee row shows "Belum terdaftar" + "+ Tambah".
    const shopeeRow = card.querySelector('[data-platform-row="shopee"]') as HTMLElement
    expect(within(shopeeRow).getByText('Belum terdaftar')).toBeTruthy()
    expect(within(shopeeRow).getByText('+ Tambah')).toBeTruthy()

    // Clean minimal footer shows password count + Detail Vault ->.
    expect(within(card).getByText('3/4 password tersimpan')).toBeTruthy()
    expect(within(card).getByText('Detail Vault →')).toBeTruthy()

    // Clicking a specific registered platform row opens AccountDetailSheet for that exact AccountView.
    fireEvent.click(within(fbRow).getByRole('button', { name: 'Facebook' }))
    const detailSheet = await screen.findByRole('dialog')
    expect(within(detailSheet).getByText(/Facebook Account/)).toBeTruthy()
    fireEvent.keyDown(detailSheet, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // Switching to `Tabel` and back to `Per Akun` works cleanly.
    fireEvent.click(tabelTab)
    expect(tabelTab.getAttribute('aria-selected')).toBe('true')
    expect(perAkunTab.getAttribute('aria-selected')).toBe('false')
    expect(container.querySelector('[data-vault-card="sliceoflivou"]')).toBeNull()
    expect(screen.getByRole('tablist', { name: 'Filter platform' })).toBeTruthy()

    fireEvent.click(perAkunTab)
    expect(perAkunTab.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('[data-vault-card="sliceoflivou"]')).toBeTruthy()
    expect(screen.getByRole('tablist', { name: 'Filter cepat akun' })).toBeTruthy()
  })

  it('toggles Facebook/Threads Link2 cross-post, cycles TikTok Keranjang status, and pre-fills AccountFormDialog on + Tambah', async () => {
    ensureRadixDomPolyfills()
    const crossPostRequests: Array<{ method: string; body: Record<string, unknown> }> = []
    const accountPatchRequests: Array<{ url: string; body: Record<string, unknown> }> = []
    const accountCreateRequests: Array<Record<string, unknown>> = []

    const accounts: AccountView[] = [
      makeAccount({ id: 'a-ig', platform: 'instagram', username: '@alpha' }),
      makeAccount({ id: 'a-fb', platform: 'facebook', username: '@alpha' }),
      makeAccount({ id: 'a-th', platform: 'threads', username: '@alpha' }),
      makeAccount({
        id: 'a-tt',
        platform: 'tiktok',
        username: '@alpha',
        tiktokCartStatus: 'ready',
      }),
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url === '/api/auth/identity') {
          return Response.json({
            member: {
              id: 'member-founder',
              name: 'Founder',
              type: 'human',
              username: 'founder',
              role: 'admin',
              accountLevel: 'founder',
              allowedPages: null,
              pagePermissions: null,
              canManageDeviceConnections: true,
            },
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({ prefs: { deviceAliases: {} } })
        }
        if (url === '/api/accounts/cross-post' && init?.method === 'POST') {
          crossPostRequests.push({
            method: init.method,
            body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>,
          })
          return Response.json({ ok: true })
        }
        if (url === '/api/accounts' && init?.method === 'POST') {
          accountCreateRequests.push(
            JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>,
          )
          return Response.json({ id: `created-${accountCreateRequests.length}` }, { status: 201 })
        }
        if (url.startsWith('/api/accounts/') && init?.method === 'PATCH') {
          accountPatchRequests.push({
            url,
            body: JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>,
          })
          return Response.json({ ok: true })
        }
        if (url.includes('/api/options')) {
          return Response.json({ members: [] })
        }
        return Response.json({ accounts })
      }),
    )

    const { container } = render(
      <AccountRegistryPanel
        initialAccounts={accounts}
        initialCrossPostPrefs={{
          alpha: { instagramToFacebook: false, instagramToThreads: false },
        }}
      />,
    )

    await screen.findByRole('button', { name: '+ Account' })

    const card = container.querySelector('[data-vault-card="alpha"]') as HTMLElement
    expect(card).toBeTruthy()

    // 1. Click Link2 toggle on Facebook -> persists POST /api/accounts/cross-post & lights up active state.
    const fbLinkBtn = within(card).getByRole('button', {
      name: 'Aktifkan auto-post IG ke Facebook untuk @alpha',
    })
    expect(fbLinkBtn.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(fbLinkBtn)

    await waitFor(() => expect(crossPostRequests).toHaveLength(1))
    expect(crossPostRequests[0]).toEqual({
      method: 'POST',
      body: {
        identity: 'alpha',
        instagramToFacebook: true,
        instagramToThreads: false,
      },
    })
    expect(
      within(card)
        .getByRole('button', { name: 'Nonaktifkan auto-post IG ke Facebook untuk @alpha' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
    // Did NOT open detail sheet on stopPropagation.
    expect(screen.queryByRole('dialog')).toBeNull()

    // 2. Click Link2 toggle on Threads -> toggles only Threads while preserving Facebook=true.
    const thLinkBtn = within(card).getByRole('button', {
      name: 'Aktifkan auto-post IG ke Threads untuk @alpha',
    })
    fireEvent.click(thLinkBtn)
    await waitFor(() => expect(crossPostRequests).toHaveLength(2))
    expect(crossPostRequests[1]).toEqual({
      method: 'POST',
      body: {
        identity: 'alpha',
        instagramToFacebook: true,
        instagramToThreads: true,
      },
    })

    // 3. Click TikTok Keranjang pill: 2-state toggle Aktif <-> Tidak Aktif via PATCH /api/accounts/a-tt.
    const tiktokRow = card.querySelector('[data-platform-row="tiktok"]') as HTMLElement
    const cartBtn = within(tiktokRow).getByRole('button', { name: 'Aktif' })
    fireEvent.click(cartBtn)

    await waitFor(() => expect(accountPatchRequests).toHaveLength(1))
    expect(accountPatchRequests[0]).toEqual({
      url: '/api/accounts/a-tt',
      body: { tiktokCartStatus: 'not_ready' },
    })
    await within(tiktokRow).findByRole('button', { name: 'Tidak Aktif' })

    fireEvent.click(within(tiktokRow).getByRole('button', { name: 'Tidak Aktif' }))
    await waitFor(() => expect(accountPatchRequests).toHaveLength(2))
    expect(accountPatchRequests[1]).toEqual({
      url: '/api/accounts/a-tt',
      body: { tiktokCartStatus: 'ready' },
    })
    await within(tiktokRow).findByRole('button', { name: 'Aktif' })

    // 3b. Instagram & Facebook also render interactive 2-state Keranjang pills (legacy unreviewed displays as Tidak Aktif), while Threads stays "—".
    const igRow = card.querySelector('[data-platform-row="instagram"]') as HTMLElement
    fireEvent.click(within(igRow).getByRole('button', { name: 'Tidak Aktif' }))
    await waitFor(() => expect(accountPatchRequests).toHaveLength(3))
    expect(accountPatchRequests[2]).toEqual({
      url: '/api/accounts/a-ig',
      body: { tiktokCartStatus: 'ready' },
    })
    await within(igRow).findByRole('button', { name: 'Aktif' })

    const fbRow = card.querySelector('[data-platform-row="facebook"]') as HTMLElement
    expect(within(fbRow).getByRole('button', { name: 'Tidak Aktif' })).toBeTruthy()

    const threadsRow = card.querySelector('[data-platform-row="threads"]') as HTMLElement
    expect(
      within(threadsRow).queryByRole('button', { name: /Tidak Aktif|Belum Cek|Upload Saja|Aktif/ }),
    ).toBeNull()

    // 4. Click + Tambah on unregistered Shopee row -> opens vertical 5-platform Tambah Akun dialog with Shopee pre-filled.
    const shopeeRow = card.querySelector('[data-platform-row="shopee"]') as HTMLElement
    fireEvent.click(within(shopeeRow).getByRole('button', { name: /\+ Tambah/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Tambah Akun')).toBeTruthy()
    const createPlatformRows = Array.from(dialog.querySelectorAll('[data-create-platform]')).map(
      (el) => el.getAttribute('data-create-platform'),
    )
    expect(createPlatformRows).toEqual(['instagram', 'facebook', 'threads', 'tiktok', 'shopee'])

    const shopeeUsernameInput = within(dialog).getByLabelText('Username Shopee') as HTMLInputElement
    expect(shopeeUsernameInput.value).toBe('@alpha')
    expect((within(dialog).getByLabelText('Username Instagram') as HTMLInputElement).value).toBe('')
    expect(within(dialog).getByLabelText('Email Shopee')).toBeTruthy()
    expect(within(dialog).getByLabelText('Password Shopee')).toBeTruthy()

    // Closing dialog and clicking + Account resets pre-fill defaults and supports saving multiple platforms at once.
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: '+ Account' }))
    const freshDialog = await screen.findByRole('dialog')
    expect((within(freshDialog).getByLabelText('Username Shopee') as HTMLInputElement).value).toBe('')

    fireEvent.change(within(freshDialog).getByLabelText('Username Instagram'), {
      target: { value: '@brandbaru' },
    })
    fireEvent.change(within(freshDialog).getByLabelText('Email Instagram'), {
      target: { value: 'ig@brandbaru.id' },
    })
    fireEvent.change(within(freshDialog).getByLabelText('Username TikTok'), {
      target: { value: '@brandbaru' },
    })
    fireEvent.click(within(freshDialog).getByRole('button', { name: 'Simpan (2)' }))

    await waitFor(() => expect(accountCreateRequests).toHaveLength(2))
    expect(accountCreateRequests).toEqual([
      { platform: 'instagram', username: '@brandbaru', email: 'ig@brandbaru.id' },
      { platform: 'tiktok', username: '@brandbaru', email: null },
    ])
  })

  it('filters Vault Cards by quick filter pills and connected device alias search', async () => {
    ensureRadixDomPolyfills()
    const nowIso = new Date().toISOString()
    const staleIso = new Date(Date.now() - 10 * 60_000).toISOString()

    const accounts: AccountView[] = [
      makeAccount({
        id: 'a-ig',
        platform: 'instagram',
        username: '@alpha',
        tiktokCartStatus: 'ready',
        deviceSlot: {
          deviceId: 'dev-live',
          deviceName: 'SM-S901E',
          deviceState: 'device',
          deviceLastSeenAt: nowIso,
          bridgeId: 'b1',
          bridgeName: 'Studio 1',
          slotNumber: 1,
          sessionStatus: 'verified',
        },
      }),
      makeAccount({
        id: 'a-tt',
        platform: 'tiktok',
        username: '@alpha',
        tiktokCartStatus: 'ready',
        deviceSlot: {
          deviceId: 'dev-live',
          deviceName: 'SM-S901E',
          deviceState: 'device',
          deviceLastSeenAt: nowIso,
          bridgeId: 'b1',
          bridgeName: 'Studio 1',
          slotNumber: 1,
          sessionStatus: 'verified',
        },
      }),
      makeAccount({
        id: 'b-tt',
        platform: 'tiktok',
        username: '@beta',
        tiktokCartStatus: 'not_ready',
        deviceSlot: {
          deviceId: 'dev-off',
          deviceName: 'Redmi Note',
          deviceState: 'offline',
          deviceLastSeenAt: staleIso,
          bridgeId: 'b1',
          bridgeName: 'Studio 1',
          slotNumber: 2,
          sessionStatus: 'verified',
        },
      }),
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === '/api/auth/identity') {
          return Response.json({
            member: {
              id: 'member-founder',
              name: 'Founder',
              type: 'human',
              username: 'founder',
              role: 'admin',
              accountLevel: 'founder',
              allowedPages: null,
              pagePermissions: null,
              canManageDeviceConnections: true,
            },
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({
            prefs: { deviceAliases: { 'dev-live': 'Galaxy Utama', 'dev-off': 'HP Gudang' } },
          })
        }
        return Response.json({ accounts })
      }),
    )

    const { container } = render(
      <AccountRegistryPanel
        initialAccounts={accounts}
        initialCrossPostPrefs={{
          alpha: { instagramToFacebook: true, instagramToThreads: false },
        }}
      />,
    )

    await screen.findByRole('button', { name: '+ Account' })
    await waitFor(() => expect(screen.getAllByText('Galaxy Utama').length).toBeGreaterThanOrEqual(1))

    const quickFilters = screen.getByRole('tablist', { name: 'Filter cepat akun' })

    fireEvent.click(within(quickFilters).getByRole('tab', { name: 'Auto-post IG' }))
    expect(container.querySelector('[data-vault-card="alpha"]')).toBeTruthy()
    expect(container.querySelector('[data-vault-card="beta"]')).toBeNull()

    fireEvent.click(within(quickFilters).getByRole('tab', { name: 'Keranjang Tidak Aktif' }))
    expect(container.querySelector('[data-vault-card="alpha"]')).toBeNull()
    expect(container.querySelector('[data-vault-card="beta"]')).toBeTruthy()

    fireEvent.click(within(quickFilters).getByRole('tab', { name: 'Keranjang Aktif' }))
    expect(container.querySelector('[data-vault-card="alpha"]')).toBeTruthy()
    expect(container.querySelector('[data-vault-card="beta"]')).toBeNull()

    fireEvent.click(within(quickFilters).getByRole('tab', { name: 'HP Offline' }))
    expect(container.querySelector('[data-vault-card="alpha"]')).toBeNull()
    expect(container.querySelector('[data-vault-card="beta"]')).toBeTruthy()

    fireEvent.click(within(quickFilters).getByRole('tab', { name: 'Semua' }))
    expect(container.querySelector('[data-vault-card="alpha"]')).toBeTruthy()
    expect(container.querySelector('[data-vault-card="beta"]')).toBeTruthy()

    // Search by device alias matches only the vault card connected to that device.
    fireEvent.change(screen.getByLabelText('Cari akun'), { target: { value: 'Galaxy Utama' } })
    expect(container.querySelector('[data-vault-card="alpha"]')).toBeTruthy()
    expect(container.querySelector('[data-vault-card="beta"]')).toBeNull()
  })
})

describe('AccountDetailSheet & AccountHistoryDialog — Compact trigger, newest-first audit log & filters', () => {
  it('renders compact Riwayat Akun button without eager fetch, opens AccountHistoryDialog newest-first, and filters by category', async () => {
    ensureRadixDomPolyfills()
    const historyFetches: string[] = []
    const account = makeAccount({
      id: 'acc-hist-1',
      platform: 'tiktok',
      username: 'sliceoflivou',
    })

    const sampleHistory = [
      {
        id: 'h-1',
        field: 'passwordReveal',
        oldValue: null,
        newValue: 'Password dibuka / disalin',
        hadOldValue: false,
        hadNewValue: true,
        changedBy: 'Rina',
        changedAt: '2026-12-19T12:00:00.000Z',
      },
      {
        id: 'h-2',
        field: 'password',
        oldValue: null,
        newValue: null,
        hadOldValue: true,
        hadNewValue: true,
        changedBy: 'Founder',
        changedAt: '2026-12-19T11:30:00.000Z',
      },
      {
        id: 'h-3',
        field: 'deviceSlot',
        oldValue: null,
        newValue: 'S22 Studio · Combo 1',
        hadOldValue: false,
        hadNewValue: true,
        changedBy: 'Budi',
        changedAt: '2026-12-19T11:00:00.000Z',
      },
      {
        id: 'h-4',
        field: 'crossPostFacebook',
        oldValue: 'off',
        newValue: 'on',
        hadOldValue: true,
        hadNewValue: true,
        changedBy: 'Budi',
        changedAt: '2026-12-19T10:30:00.000Z',
      },
      {
        id: 'h-5',
        field: 'tiktokCartStatus',
        oldValue: 'unreviewed',
        newValue: 'ready',
        hadOldValue: true,
        hadNewValue: true,
        changedBy: 'Rina',
        changedAt: '2026-12-19T10:00:00.000Z',
      },
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/history')) {
          historyFetches.push(url)
          return Response.json({ history: sampleHistory })
        }
        if (url.includes('/api/options')) return Response.json({ members: [] })
        if (url === '/api/internal-inventory/connections') return Response.json({ connections: [] })
        if (url === '/api/internal-inventory/device-slots') {
          return Response.json({ platformSlotsByDevice: {}, slotsByDevice: {} })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({ prefs: { hiddenDeviceIds: [], deviceAliases: {} } })
        }
        return Response.json({})
      }),
    )

    render(
      <AccountDetailSheet
        account={account}
        open
        onOpenChange={vi.fn()}
        canEdit
        canManage
        canManageDevices={false}
        onChanged={vi.fn()}
        onRevealPassword={vi.fn()}
        onOpenLinkTool={vi.fn()}
        onOpenUnlinkTool={vi.fn()}
        onJumpToDevice={vi.fn()}
      />,
    )

    const sheet = await screen.findByRole('dialog')
    const trigger = within(sheet).getByRole('button', { name: /Riwayat Akun.*Lihat Riwayat/i })
    expect(trigger).toBeTruthy()
    expect(within(sheet).getByText('Perubahan password, perangkat, status & akses')).toBeTruthy()
    // Drawer stays compact: no inline timeline items and no eager /history fetch.
    expect(sheet.querySelector('ol')).toBeNull()
    expect(within(sheet).queryByText('Password dibuka / disalin')).toBeNull()
    expect(historyFetches).toHaveLength(0)

    // Clicking Lihat Riwayat opens AccountHistoryDialog and fetches history on demand.
    fireEvent.click(trigger)
    await waitFor(() => expect(historyFetches).toEqual(['/api/accounts/acc-hist-1/history']))

    const historyDialog = await screen.findByRole('dialog', { name: 'Riwayat Akun' })
    expect(within(historyDialog).getByText('@sliceoflivou · TikTok')).toBeTruthy()
    expect(await within(historyDialog).findByText('5 catatan')).toBeTruthy()

    // Newest-first order preserved directly from API response.
    const items = within(historyDialog).getAllByRole('listitem')
    expect(items).toHaveLength(5)
    expect(items[0].textContent).toContain('Akses Password')
    expect(items[0].textContent).toContain('Oleh Rina')
    expect(items[0].textContent).toContain('Password dibuka / disalin')
    expect(items[0].textContent).not.toContain('— →')

    expect(items[1].textContent).toContain('Password diubah')
    expect(items[1].textContent).toContain('Oleh Founder')
    expect(within(items[1]).getByRole('button', { name: 'Nilai lama ••••' })).toBeTruthy()
    expect(within(items[1]).getByRole('button', { name: 'Nilai baru ••••' })).toBeTruthy()

    expect(items[2].textContent).toContain('Perangkat HP')
    expect(items[2].textContent).toContain('Terhubung ke S22 Studio · Combo 1')

    expect(items[3].textContent).toContain('Auto-post IG → Facebook')
    expect(items[3].textContent).toContain('Nonaktif → Aktif')

    expect(items[4].textContent).toContain('Status Keranjang')
    expect(items[4].textContent).toContain('Tidak Aktif → Aktif')

    // Category filter pills filter the timeline accurately.
    const filters = within(historyDialog).getByRole('tablist', {
      name: 'Filter kategori riwayat akun',
    })

    fireEvent.click(within(filters).getByRole('tab', { name: 'Kredensial' }))
    const credItems = within(historyDialog).getAllByRole('listitem')
    expect(credItems).toHaveLength(2)
    expect(credItems.map((el) => el.textContent)).toEqual([
      expect.stringContaining('Akses Password'),
      expect.stringContaining('Password diubah'),
    ])

    fireEvent.click(within(filters).getByRole('tab', { name: 'Koneksi' }))
    const connItems = within(historyDialog).getAllByRole('listitem')
    expect(connItems).toHaveLength(2)
    expect(connItems.map((el) => el.textContent)).toEqual([
      expect.stringContaining('Perangkat HP'),
      expect.stringContaining('Auto-post IG → Facebook'),
    ])

    fireEvent.click(within(filters).getByRole('tab', { name: 'Profil & Status' }))
    const profileItems = within(historyDialog).getAllByRole('listitem')
    expect(profileItems).toHaveLength(1)
    expect(profileItems[0].textContent).toContain('Status Keranjang')

    fireEvent.click(within(filters).getByRole('tab', { name: 'Semua' }))
    expect(within(historyDialog).getAllByRole('listitem')).toHaveLength(5)
  })

  it('hides password reveal buttons for non-admin, reloads history after admin reveal, and supports Coba lagi retry', async () => {
    ensureRadixDomPolyfills()
    const account = makeAccount({
      id: 'acc-hist-2',
      platform: 'instagram',
      username: '@brandalpha',
    })

    let historyCalls = 0
    let revealed = false

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url === '/api/accounts/acc-hist-2/history') {
          historyCalls += 1
          if (historyCalls === 1) {
            return Response.json({ error: 'Server sibuk sementara' }, { status: 500 })
          }
          const base = [
            {
              id: 'h-pw-1',
              field: 'password',
              oldValue: null,
              newValue: null,
              hadOldValue: true,
              hadNewValue: true,
              changedBy: 'Founder',
              changedAt: '2026-12-19T09:00:00.000Z',
            },
            {
              id: 'h-pw-del',
              field: 'password',
              oldValue: null,
              newValue: null,
              hadOldValue: true,
              hadNewValue: false,
              changedBy: 'Founder',
              changedAt: '2026-12-19T08:00:00.000Z',
            },
          ]
          return Response.json({
            history: revealed
              ? [
                  {
                    id: 'h-rev-new',
                    field: 'historyPasswordReveal',
                    oldValue: null,
                    newValue: 'Password lama dibuka',
                    hadOldValue: false,
                    hadNewValue: true,
                    changedBy: 'Sari',
                    changedAt: '2026-12-19T12:30:00.000Z',
                  },
                  ...base,
                ]
              : base,
          })
        }
        if (url === '/api/account-history/h-pw-1/reveal' && init?.method === 'POST') {
          revealed = true
          return Response.json({ oldValue: 'old-secret-demo', newValue: 'new-secret-demo' })
        }
        return Response.json({})
      }),
    )

    // 1. Non-admin (canManage={false}) hits error -> retries via Coba lagi -> sees Password diperbarui / Password dihapus without reveal buttons.
    const { rerender } = render(
      <AccountHistoryDialog
        account={account}
        open
        onOpenChange={vi.fn()}
        canManage={false}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: 'Riwayat Akun' })
    const alert = await within(dialog).findByRole('alert')
    expect(alert.textContent).toContain('Server sibuk sementara')

    fireEvent.click(within(alert).getByRole('button', { name: 'Coba lagi' }))
    await within(dialog).findByText('Password diperbarui')
    expect(within(dialog).getByText('Password dihapus')).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Nilai lama ••••' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Nilai baru ••••' })).toBeNull()

    // 2. Admin (canManage={true}) sees Nilai lama / Nilai baru buttons and confirming reveal refreshes history with Akses Password Lama.
    rerender(
      <AccountHistoryDialog
        account={account}
        open
        onOpenChange={vi.fn()}
        canManage
      />,
    )

    const oldButtons = within(dialog).getAllByRole('button', { name: 'Nilai lama ••••' })
    expect(oldButtons).toHaveLength(2)
    expect(within(dialog).getByRole('button', { name: 'Nilai baru ••••' })).toBeTruthy()

    fireEvent.click(oldButtons[0])
    const confirmDialog = await screen.findByRole('alertdialog')
    fireEvent.change(within(confirmDialog).getByLabelText('Namamu'), {
      target: { value: 'Sari' },
    })
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Buka Password' }))

    await within(confirmDialog).findByText('old-secret-demo')
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Tutup' }))

    // Reloaded history shows the newly recorded historyPasswordReveal entry at the top.
    await within(dialog).findByText('Akses Password Lama')
    const updatedItems = within(dialog).getAllByRole('listitem')
    expect(updatedItems[0].textContent).toContain('Akses Password Lama')
    expect(updatedItems[0].textContent).toContain('Oleh Sari')
    expect(updatedItems[0].textContent).toContain('Password lama dibuka')
  })
})

describe('Account Group Name — Uniting differing usernames under one Vault Card & Tambah Akun', () => {
  it('groups accounts with differing handles under one Vault Card, shows per-platform handles, pre-fills groupName on + Tambah, and submits groupName on multi-platform create', async () => {
    ensureRadixDomPolyfills()
    const createdPayloads: Array<Record<string, unknown>> = []

    const accounts: AccountView[] = [
      makeAccount({
        id: 'grp-ig',
        platform: 'instagram',
        username: '@livou.daily',
        groupName: 'Livou Daily',
      }),
      makeAccount({
        id: 'grp-tt',
        platform: 'tiktok',
        username: '@livoudaily.id',
        groupName: 'Livou Daily',
        tiktokCartStatus: 'ready',
      }),
      makeAccount({
        id: 'grp-fb',
        platform: 'facebook',
        username: 'Livou Daily Official',
        groupName: 'Livou Daily',
      }),
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url === '/api/auth/identity') {
          return Response.json({
            member: {
              id: 'member-founder',
              name: 'Founder',
              type: 'human',
              username: 'founder',
              role: 'admin',
              accountLevel: 'founder',
              allowedPages: null,
              pagePermissions: null,
              canManageDeviceConnections: true,
            },
          })
        }
        if (url === '/api/internal-inventory/preferences') {
          return Response.json({ prefs: { deviceAliases: {} } })
        }
        if (url === '/api/accounts' && init?.method === 'POST') {
          createdPayloads.push(JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>)
          return Response.json({ id: `new-${createdPayloads.length}` }, { status: 201 })
        }
        return Response.json({ accounts })
      }),
    )

    const { container } = render(
      <AccountRegistryPanel initialAccounts={accounts} initialCrossPostPrefs={{}} />,
    )

    await screen.findByRole('button', { name: '+ Account' })

    // All 3 differing handles collapse into ONE Vault Card titled "Livou Daily".
    const cards = container.querySelectorAll('[data-vault-card]')
    expect(cards).toHaveLength(1)
    const card = cards[0] as HTMLElement
    expect(within(card).getByRole('heading', { name: 'Livou Daily' })).toBeTruthy()

    // Per-platform actual handles display cleanly beneath the platform names when differing from card title.
    expect(within(card).getByText('@livou.daily')).toBeTruthy()
    expect(within(card).getByText('@livoudaily.id')).toBeTruthy()
    expect(within(card).getByText('Livou Daily Official')).toBeTruthy()

    // Clicking + Tambah on unregistered Shopee pre-fills BOTH Nama Akun (Grup) and Shopee username.
    const shopeeRow = card.querySelector('[data-platform-row="shopee"]') as HTMLElement
    fireEvent.click(within(shopeeRow).getByRole('button', { name: /\+ Tambah/ }))

    const dialog = await screen.findByRole('dialog')
    const groupInput = within(dialog).getByLabelText('Nama Akun (Grup)') as HTMLInputElement
    expect(groupInput.value).toBe('Livou Daily')
    const shopeeInput = within(dialog).getByLabelText('Username Shopee') as HTMLInputElement
    expect(shopeeInput.value).toBe('@livoudaily.id')

    fireEvent.change(shopeeInput, { target: { value: 'livou_daily_shop' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }))

    await waitFor(() => expect(createdPayloads).toHaveLength(1))
    expect(createdPayloads[0]).toEqual({
      platform: 'shopee',
      username: 'livou_daily_shop',
      email: null,
      groupName: 'Livou Daily',
    })
  })
})
