// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpacePortal } from '@/components/creator-space-portal'
import { CreatorSpaceReviewPanel } from '@/components/creator-space-review-panel'

vi.mock('@/components/mobile-navigation', () => ({ MobileNavigationAvatar: () => null }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/hooks/use-discussion-target', () => ({ useDiscussionTarget: () => undefined }))
vi.mock('@/hooks/use-creator-space-events', () => ({ useCreatorSpaceEvents: () => ({ connection: 'live', update: 0 }) }))
vi.mock('@/hooks/use-persistent-column-sizing', () => ({ usePersistentColumnSizing: () => ({ columnSizing: {}, onColumnSizingChange: vi.fn() }) }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'creator-space-test-theme' } }))
vi.mock('./discussion-notifications', () => ({ DiscussionNotifications: () => null }))
vi.mock('@/components/creator-space-submit-feedback', () => ({ CreatorSpaceConnectionBadge: () => null }))
vi.mock('@/components/reui/data-grid/data-grid', () => ({
  DataGrid: ({ children, table, onRowClick }: { children?: ReactNode; table: { data: CreatorSpaceSubmissionView[] }; onRowClick?: (row: CreatorSpaceSubmissionView) => void }) => (
    <div><button type="button" disabled={!table.data.length} data-ready={table.data.length > 0 ? 'true' : 'false'} onClick={() => { const row = table.data[0]; if (row) onRowClick?.(row) }}>Click first table row</button>{children}</div>
  ),
  DataGridContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  dataGridFeatures: [],
}))
vi.mock('@/components/reui/data-grid/data-grid-table-virtual', () => ({ DataGridTableVirtual: () => null }))
vi.mock('@/components/reui/data-grid/data-grid-scroll-area', () => ({ DataGridScrollArea: ({ children }: { children?: ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/creator-space-history-timeline', () => ({ CreatorSpaceHistoryTimeline: () => null }))
vi.mock('@/components/creator-space-table-selection', () => ({ CreatorSpaceTableSelection: ({ children }: { children?: ReactNode }) => <div>{children}</div> }))
vi.mock('@/components/creator-space-kanban', () => ({
  CreatorSpaceKanban: ({ rows, onSelect }: { rows: CreatorSpaceSubmissionView[]; onSelect: (id: string) => void }) => (
    <button type="button" disabled={!rows.length} data-ready={rows.length > 0 ? 'true' : 'false'} onClick={() => { const row = rows[0]; if (row) onSelect(row.id) }}>Click first Kanban card</button>
  ),
}))
vi.mock('@/components/creator-space-list-filters', () => ({ CreatorSpaceListFilters: () => null }))
vi.mock('@/components/creator-space-columns', () => ({ creatorSpaceColumns: () => [] }))
vi.mock('@/components/creator-space-workspace', () => ({
  CreatorSpaceWorkspace: ({ selected, discussionRequest, table, kanban }: { selected: CreatorSpaceSubmissionView | null; discussionRequest: { revisionId: string | null; nonce: number } | null; table: ReactNode; kanban?: ReactNode }) => (
    <div data-testid="workspace" data-selected-id={selected?.id ?? ''} data-discussion-revision={discussionRequest?.revisionId ?? ''} data-discussion-nonce={discussionRequest?.nonce ?? 0}>{table}{kanban}</div>
  ),
}))
vi.mock('@tanstack/react-table', () => ({ useTable: ({ data }: { data: CreatorSpaceSubmissionView[] }) => ({ data }) }))
vi.mock('@/components/ui/dialog', () => ({ Dialog: () => null, DialogContent: () => null, DialogHeader: () => null, DialogTitle: () => null }))
vi.mock('@/components/ui/alert-dialog', () => ({ AlertDialog: () => null, AlertDialogContent: () => null, AlertDialogHeader: () => null, AlertDialogTitle: () => null, AlertDialogDescription: () => null, AlertDialogFooter: () => null, AlertDialogCancel: () => null }))
vi.mock('@/components/content-upload-sheet', () => ({ NewContentSheet: () => null }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const row: CreatorSpaceSubmissionView = {
  id: 'submission-unread',
  submissionCode: 'CR-001-0001',
  creatorProfileId: 'creator-profile',
  creatorName: 'Creator A',
  creatorId: 'creator-a',
  title: 'Sample submission',
  brand: 'Brand A',
  completedOn: null,
  status: 'need_review',
  revision: 2,
  latestSequence: 2,
  driveUrl: 'https://drive.google.com/file/d/abcdefgh/view',
  linkedContentId: null,
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  paidAt: null,
  paidByName: null,
  unreadDiscussionCount: 2,
  firstUnreadRevisionId: 'unread-revision',
  unreadDiscussionAuthors: [{ kind: 'creator', id: 'creator-profile', name: 'Creator A', count: 2, firstUnreadRevisionId: 'unread-revision' }],
}

function response(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function renderPanel(mode: 'creator' | 'staff', submission = row) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/creator-space/brands')) return response({ brands: ['Brand A'] })
    if (url.includes('/api/creator-space/submissions?offset=') || url.includes('/api/creator-space/review?offset=')) return response({ submissions: [submission] })
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const panel = mode === 'creator'
    ? <CreatorSpacePortal name="Creator A" />
    : <CreatorSpaceReviewPanel canRegister={false} products={[]} members={[]} />
  return render(panel)
}

function workspace() {
  return screen.getByTestId('workspace')
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Creator Space row selection opens unread discussion', () => {
  it.each(['creator', 'staff'] as const)('%s table row opens the first unread revision, including repeat clicks', async (mode) => {
    renderPanel(mode)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Click first table row' }) as HTMLButtonElement).disabled).toBe(false))

    fireEvent.click(screen.getByRole('button', { name: 'Click first table row' }))
    expect(workspace().getAttribute('data-selected-id')).toBe(row.id)
    expect(workspace().getAttribute('data-discussion-revision')).toBe('unread-revision')
    expect(workspace().getAttribute('data-discussion-nonce')).toBe('1')

    fireEvent.click(screen.getByRole('button', { name: 'Click first table row' }))
    expect(workspace().getAttribute('data-discussion-revision')).toBe('unread-revision')
    expect(workspace().getAttribute('data-discussion-nonce')).toBe('2')
  })

  it.each(['creator', 'staff'] as const)('%s Kanban card selection opens unread discussion', async (mode) => {
    renderPanel(mode)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Click first Kanban card' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Click first Kanban card' }))
    expect(workspace().getAttribute('data-selected-id')).toBe(row.id)
    expect(workspace().getAttribute('data-discussion-revision')).toBe('unread-revision')
  })

  it.each(['creator', 'staff'] as const)('%s row without unread chat only selects the preview', async (mode) => {
    const noUnread = { ...row, unreadDiscussionCount: 0, firstUnreadRevisionId: null, unreadDiscussionAuthors: [] }
    renderPanel(mode, noUnread)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Click first table row' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Click first table row' }))
    expect(workspace().getAttribute('data-selected-id')).toBe(row.id)
    expect(workspace().getAttribute('data-discussion-revision')).toBe('')
    expect(workspace().getAttribute('data-discussion-nonce')).toBe('0')
  })
})
