// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CreatorSpacePortal } from '@/components/creator-space-portal'

type ResponseData = { ok: boolean; body: unknown }
type FetchCall = { url: string; method: string; body?: string }

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn(), back: vi.fn() }))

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
vi.mock('@/components/creator-space-list-filters', () => ({ CreatorSpaceListFilters: () => null }))
vi.mock('@/components/creator-space-columns', () => ({ creatorSpaceColumns: () => [] }))
vi.mock('@/components/creator-space-workspace', () => ({ CreatorSpaceWorkspace: () => null }))
vi.mock('@tanstack/react-table', () => ({ useTable: () => ({}) }))
vi.mock('@/components/ui/dialog', async () => {
  const React = await import('react')
  const DialogOpenContext = React.createContext(false)
  return {
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (
      <DialogOpenContext.Provider value={open}>{children}</DialogOpenContext.Provider>
    ),
    DialogContent: ({ children, className }: { children: ReactNode; className?: string }) => {
      const open = React.useContext(DialogOpenContext)
      return open ? <div role="dialog" aria-label="Kiriman" className={className}>{children}</div> : null
    },
    DialogHeader: ({ children, className }: { children: ReactNode; className?: string }) => <div className={className}>{children}</div>,
    DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  }
})
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, disabled }: { value: string; onValueChange: (value: string) => void; disabled?: boolean }) => (
    <select aria-label="Brand" value={value} disabled={disabled} onChange={(event) => onValueChange(event.target.value)}>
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
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  calls.length = 0
  submitResponses = []
  holdSubmit = false
  resolveSubmit = undefined
})

function setupPortal() {
  vi.stubGlobal('fetch', fetchMock)
  render(<CreatorSpacePortal name="Creator A" />)
  fireEvent.click(screen.getByRole('button', { name: '+ New Content' }))
}

function fillValidForm(url = 'https://drive.google.com/file/d/file-one/view') {
  fireEvent.change(screen.getByRole('combobox', { name: 'Brand' }), { target: { value: 'Brand A' } })
  fireEvent.change(screen.getByRole('textbox', { name: /Link File Google Drive/ }), { target: { value: url } })
}

function postCalls() {
  return calls.filter((call) => call.url === '/api/creator-space/submissions' && call.method === 'POST')
}

describe('Creator Space Portal submit integration', () => {
  it('shows the two-line checking trace for the real request and prevents duplicate submits while it is pending', async () => {
    setupPortal()
    fillValidForm()
    holdSubmit = true

    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    const status = await screen.findByRole('status', { name: 'Status pengiriman' })
    expect(status.querySelectorAll('[data-slot="trace-line"]')).toHaveLength(2)
    expect(status.textContent).toContain('Memeriksa link dan akses media…')
    expect(status.textContent).toContain('Menunggu konfirmasi server…')
    expect(postCalls()).toHaveLength(1)
    expect(JSON.parse(postCalls()[0].body ?? '{}')).toEqual({ brand: 'Brand A', driveUrl: 'https://drive.google.com/file/d/file-one/view' })

    const submit = screen.getByRole('button', { name: 'Memeriksa…' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    fireEvent.click(submit)
    expect(postCalls()).toHaveLength(1)

    await act(async () => {
      resolveSubmit?.({ ok: true, body: { id: 'submission-created' } })
      await Promise.resolve()
    })
  })

  it('shows a transparent success dialog and autocloses after server confirmation', async () => {
    submitResponses = [{ ok: true, body: { id: 'submission-created' } }]
    setupPortal()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    const successText = await screen.findByText('Kiriman berhasil disimpan')
    const success = successText.closest('[data-slot="trace"]')
    expect(success?.textContent).toContain('Kiriman berhasil disimpan')
    expect(success?.textContent).toContain('Kiriman menunggu review.')
    expect(screen.getByRole('dialog').className).toContain('bg-transparent')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 2500 })
    expect(postCalls()).toHaveLength(1)
  })

  it('keeps the failed URL editable and retries using the updated link', async () => {
    submitResponses = [
      { ok: false, body: { error: 'Akses file Google Drive ditolak.' } },
      { ok: true, body: { id: 'submission-created' } },
    ]
    setupPortal()
    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Akses file Google Drive ditolak.')
    const driveInput = screen.getByRole('textbox', { name: /Link File Google Drive/ }) as HTMLInputElement
    expect(driveInput.disabled).toBe(false)
    fireEvent.change(driveInput, { target: { value: 'https://drive.google.com/file/d/file-two/view' } })
    expect(driveInput.value).toBe('https://drive.google.com/file/d/file-two/view')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Kiriman berhasil disimpan')
    expect(postCalls()).toHaveLength(2)
    expect(JSON.parse(postCalls()[1].body ?? '{}')).toEqual({ brand: 'Brand A', driveUrl: 'https://drive.google.com/file/d/file-two/view' })
  })
})
