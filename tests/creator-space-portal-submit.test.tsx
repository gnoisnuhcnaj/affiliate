// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { MotionConfig } from 'motion/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CreatorSpacePortal } from '@/components/creator-space-portal'

type ResponseData = { ok: boolean; body: unknown }
type FetchCall = { url: string; method: string; body?: string }

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn(), back: vi.fn() }))
const closingDialogs = vi.hoisted(() => [] as { className?: string; text: string }[])

// Animation/keyboard behavior is covered by the real BEUI field test and browser QC.
vi.mock('@/components/motion/tabs', async () => {
  const React = await import('react')
  const Context = React.createContext({ value: '', change: (_value: string) => {} })
  return {
    Tabs: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => <Context.Provider value={{ value, change: onValueChange }}>{children}</Context.Provider>,
    TabsList: ({ children }: { children: ReactNode }) => <div role="tablist">{children}</div>,
    TabsTrigger: ({ value, children }: { value: string; children: ReactNode }) => { const ctx = React.useContext(Context); return <button type="button" role="tab" aria-selected={ctx.value === value} onClick={() => ctx.change(value)}>{children}</button> },
    TabsContent: ({ value, children }: { value: string; children: ReactNode }) => React.useContext(Context).value === value ? <div role="tabpanel">{children}</div> : null,
  }
})
vi.mock('@/hooks/use-creator-link-validation', () => ({ useCreatorLinkValidation: (links: string[]) => ({ states: links.map(() => ({ status: 'valid' })), allValid: true, retry: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/hooks/use-discussion-target', () => ({ useDiscussionTarget: vi.fn() }))
vi.mock('@/hooks/use-creator-space-events', () => ({ useCreatorSpaceEvents: () => ({ connection: 'live', update: 0 }) }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'creator-space-test-theme' } }))
vi.mock('./discussion-notifications', () => ({ DiscussionNotifications: () => null }))
vi.mock('@/components/reui/data-grid/data-grid', () => ({
  DataGrid: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DataGridContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  dataGridFeatures: [],
}))
vi.mock('@/components/reui/data-grid/data-grid-table-virtual', () => ({ DataGridTableVirtual: () => null }))
vi.mock('@/components/reui/data-grid/data-grid-scroll-area', () => ({ DataGridScrollArea: ({ children }: { children?: ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/creator-space-history-timeline', () => ({ CreatorSpaceHistoryTimeline: () => null }))
vi.mock('@/components/creator-space-table-selection', () => ({ CreatorSpaceTableSelection: ({ children }: { children?: ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/creator-space-kanban', () => ({ CreatorSpaceKanban: () => null }))
vi.mock('@/components/creator-space-list-filters', () => ({ CreatorSpaceListFilters: ({ label }: { label?: ReactNode }) => <>{label}</> }))
vi.mock('@/components/creator-space-columns', () => ({ creatorSpaceColumns: () => [] }))
vi.mock('@/components/creator-space-workspace', () => ({ CreatorSpaceWorkspace: ({ filters }: { filters?: ReactNode }) => <>{filters}</> }))
vi.mock('@tanstack/react-table', () => ({ useTable: () => ({}) }))
vi.mock('@/components/ui/dialog', async () => {
  const React = await import('react')
  const DialogContext = React.createContext<{ open: boolean; onOpenChange: (open: boolean) => void }>({ open: false, onOpenChange: () => undefined })
  return {
    Dialog: ({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) => (
      <DialogContext.Provider value={{ open, onOpenChange }}>{children}</DialogContext.Provider>
    ),
    DialogContent: ({ children, className, showCloseButton }: { children: ReactNode; className?: string; showCloseButton?: boolean }) => {
      const { open, onOpenChange } = React.useContext(DialogContext)
      if (!open) {
        closingDialogs.push({ className, text: renderToStaticMarkup(<>{children}</>) })
      }
      return open ? (
        <div role="dialog" aria-label="Kiriman" className={className}>
          {children}
          {showCloseButton && <button type="button" aria-label="Test close dialog" onClick={() => onOpenChange(false)} />}
        </div>
      ) : null
    },
    DialogHeader: ({ children, className }: { children: ReactNode; className?: string }) => <div className={className}>{children}</div>,
    DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  }
})
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange }: { value: string; onValueChange: (value: string) => void }) => (
    <select aria-label="Brand" value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="">Pilih brand</option>
      <option value="Brand A">Brand A</option>
    </select>
  ),
  SelectContent: () => null,
  SelectGroup: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
  SelectValue: () => null,
}))

const calls: FetchCall[] = []
let submitResponses: ResponseData[] = []
let holdSubmit = false
let resolveSubmit: ((data: ResponseData) => void) | undefined
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  const method = init?.method ?? 'GET'
  const body = typeof init?.body === 'string' ? init.body : undefined
  calls.push({ url, method, body })

  if (url.includes('/api/creator-space/submissions') && method === 'POST') {
    if (holdSubmit) {
      return await new Promise<Response>((done) => {
        resolveSubmit = (data) => done(new Response(JSON.stringify(data.body), { status: data.ok ? 201 : 422, headers: { 'Content-Type': 'application/json' } }))
      })
    }
    const next = submitResponses.shift() ?? { ok: true, body: { id: 'submission-created' } }
    return new Response(JSON.stringify(next.body), { status: next.ok ? 201 : 422, headers: { 'Content-Type': 'application/json' } })
  }

  if (url.includes('/api/creator-space/brands')) {
    return new Response(JSON.stringify({ brands: ['Brand A'] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  if (url.includes('/api/creator-space/submissions')) {
    return new Response(JSON.stringify({ submissions: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  calls.length = 0
  closingDialogs.length = 0
  submitResponses = []
  holdSubmit = false
  resolveSubmit = undefined
})

it('places + New Content beside the Liquid Glass filter bar and exposes the active Creator identity in the header', () => {
  vi.stubGlobal('fetch', fetchMock)
  const { container } = render(<MotionConfig reducedMotion="always"><CreatorSpacePortal name="Creator A" /></MotionConfig>)
  const button = screen.getByRole('button', { name: '+ New Content' })
  expect(screen.getByRole('group', { name: 'Filter kiriman' })).toBeTruthy()
  expect(button.parentElement?.querySelector('[role="group"][aria-label="Filter kiriman"]')).not.toBeNull()
  expect(container.querySelector('header [aria-label="Creator aktif"]')?.textContent).toBe('Creator A')
  expect(container.firstElementChild?.className).toContain('gap-4')
})

function setupPortal() {
  vi.stubGlobal('fetch', fetchMock)
  render(<MotionConfig reducedMotion="always"><CreatorSpacePortal name="Creator A" /></MotionConfig>)
  fireEvent.click(screen.getByRole('button', { name: '+ New Content' }))
}

function fillValidForm(url = 'https://drive.google.com/file/d/file-one/view') {
  fireEvent.change(screen.getByRole('combobox', { name: 'Brand' }), { target: { value: 'Brand A' } })
  fireEvent.change(screen.getByRole('textbox', { name: /Link Media Google Drive/ }), { target: { value: url } })
}

function postCalls() {
  return calls.filter((call) => call.url === '/api/creator-space/submissions' && call.method === 'POST')
}

describe('Creator Space Portal submit integration', () => {
  it('shows a disabled Auto format field in the same card as Brand', () => {
    setupPortal()
    const format = screen.getByRole('textbox', { name: 'Format' }) as HTMLInputElement
    expect(format.disabled).toBe(true)
    expect(format.placeholder).toBe('Auto')
    expect(format.closest('[data-slot="field-group"]')?.contains(screen.getByRole('combobox', { name: 'Brand' }))).toBe(true)
  })
  it('derives Carousel when adding media and returns to one field when removing it', () => {
    setupPortal()
    fillValidForm()
    expect(screen.queryByRole('tab')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '+ Tambah Media' }))
    expect((screen.getByRole('textbox', { name: 'Format' }) as HTMLInputElement).value).toBe('Carousel')
    expect((screen.getByRole('textbox', { name: 'Slide 1 · Cover' }) as HTMLInputElement).value).toContain('file-one')
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Slide 2' }))
    expect(screen.getByRole('textbox', { name: 'Link Media Google Drive' })).toBeTruthy()
  })
  it('disables submit for missing Brand, empty links and invalid folder links', () => {
    setupPortal()
    expect(screen.getByRole('button', { name: 'Kirim' }).hasAttribute('disabled')).toBe(true)
    fillValidForm('https://drive.google.com/drive/folders/FOLDER_ID_001')
    const button = screen.getByRole('button', { name: 'Kirim' })
    expect(button.hasAttribute('disabled')).toBe(true)
    fireEvent.click(button)
    expect(screen.queryByRole('button', { name: 'Baca folder' })).toBeNull()
    expect(postCalls()).toHaveLength(0)
  })
  it('replaces the form immediately with one checking line and prevents another pending request', async () => {
    setupPortal()
    fillValidForm()
    holdSubmit = true

    const submitButton = screen.getByRole('button', { name: 'Kirim' })
    fireEvent.click(submitButton)
    fireEvent.click(submitButton)

    const status = await screen.findByRole('status', { name: 'Status pengiriman' })
    expect(status.textContent).toBe('Memeriksa dan mengirim kiriman…')
    expect(status.querySelector('[data-slot="spinner"]')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: /Link Media Google Drive/ })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Brand' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Batal' })).toBeNull()
    expect(postCalls()).toHaveLength(1)
    expect(JSON.parse(postCalls()[0].body ?? '{}')).toEqual({ brand: 'Brand A', mediaFormat: 'auto', mediaLinks: ['https://drive.google.com/file/d/file-one/view'] })

    expect(screen.queryByRole('button', { name: 'Test close dialog' })).toBeNull()

    await act(async () => {
      resolveSubmit?.({ ok: true, body: { id: 'submission-created' } })
      await Promise.resolve()
    })
  })

  it('keeps success feedback and the dialog surface together through autoclose', async () => {
    submitResponses = [{ ok: true, body: { id: 'submission-created' } }]
    setupPortal()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    const successText = await screen.findByText('Kiriman berhasil dikirim')
    expect(successText.textContent).toBe('Kiriman berhasil dikirim')
    expect(successText.parentElement?.querySelector('svg.text-success')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: /Link Media Google Drive/ })).toBeNull()
    expect(screen.getByRole('dialog').className).not.toContain('bg-transparent')
    closingDialogs.length = 0
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 2500 })
    expect(closingDialogs.some(dialog => dialog.text.includes('Kiriman berhasil dikirim') && !dialog.className?.includes('bg-transparent'))).toBe(true)
    expect(postCalls()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '+ New Content' }))
    expect(screen.getByRole('textbox', { name: /Link Media Google Drive/ })).toHaveProperty('value', '')
    expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveProperty('value', '')
    expect(screen.queryByRole('status', { name: 'Status pengiriman' })).toBeNull()
  })

  it('keeps success feedback stable when manually closing before autoclose', async () => {
    submitResponses = [{ ok: true, body: { id: 'submission-created' } }]
    setupPortal()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    await screen.findByText('Kiriman berhasil dikirim')
    closingDialogs.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Test close dialog' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(closingDialogs.some(dialog => dialog.text.includes('Kiriman berhasil dikirim'))).toBe(true)
  })

  it('shows a duplicate failure instead of the Drive sharing hint', async () => {
    submitResponses = [{ ok: false, body: { error: 'Duplikat: link file Google Drive sudah pernah digunakan.' } }]
    setupPortal()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    const alert = await screen.findByRole('alert', { name: 'Status pengiriman' })
    expect(alert.textContent).toBe('Duplikat: link file Google Drive sudah pernah digunakan.')
    expect(screen.queryByText(/Pastikan akses file/)).toBeNull()
  })

  it('shows actual failure feedback, then clears only URL and restores Retry with the brand retained', async () => {
    submitResponses = [{ ok: false, body: { error: 'Akses file Google Drive ditolak.' } }]
    setupPortal()
    fillValidForm()
    vi.useFakeTimers()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
      for (let index = 0; index < 8; index++) await Promise.resolve()
    })

    const alert = screen.getByRole('alert', { name: 'Status pengiriman' })
    expect(alert.textContent).toBe('Akses file Google Drive ditolak.')
    expect(alert.querySelector('svg.text-destructive')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: /Link Media Google Drive/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Batal' })).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(2999) })
    expect(screen.getByRole('alert', { name: 'Status pengiriman' })).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    const driveInput = screen.getByRole('textbox', { name: /Link Media Google Drive/ }) as HTMLInputElement
    const brandSelect = screen.getByRole('combobox', { name: 'Brand' }) as HTMLSelectElement
    expect(driveInput.value).toBe('')
    expect(brandSelect.value).toBe('Brand A')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
    expect(screen.queryByText('Link wajib diisi.')).toBeNull()

    fireEvent.change(driveInput, { target: { value: 'https://drive.google.com/file/d/file-two/view' } })
    submitResponses = [{ ok: true, body: { id: 'submission-created' } }]
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
      for (let index = 0; index < 8; index++) await Promise.resolve()
    })
    expect(screen.getByText('Kiriman berhasil dikirim')).toBeTruthy()
    expect(postCalls()).toHaveLength(2)
    expect(JSON.parse(postCalls()[1].body ?? '{}')).toEqual({ brand: 'Brand A', mediaFormat: 'auto', mediaLinks: ['https://drive.google.com/file/d/file-two/view'] })
  })

  it('cleans up a failure timer on close and resets feedback and form on reopen', async () => {
    submitResponses = [{ ok: false, body: { error: 'Akses file Google Drive ditolak.' } }]
    setupPortal()
    fillValidForm()
    vi.useFakeTimers()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
      for (let index = 0; index < 8; index++) await Promise.resolve()
    })
    expect(screen.getByRole('alert', { name: 'Status pengiriman' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Test close dialog' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(1850) })
    fireEvent.click(screen.getByRole('button', { name: '+ New Content' }))

    expect(screen.getByRole('combobox', { name: 'Brand' })).toHaveProperty('value', '')
    expect(screen.getByRole('textbox', { name: /Link Media Google Drive/ })).toHaveProperty('value', '')
    expect(screen.getByRole('button', { name: 'Kirim' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
