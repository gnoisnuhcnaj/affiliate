// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpaceKanban } from '@/components/creator-space-kanban'

vi.mock('motion/react', () => ({ useReducedMotion: () => true }))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => <span data-testid="border-trail" /> }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'creator-space-test-theme' } }))
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div role="menu">{children}</div>,
  DropdownMenuGroup: ({ children }: { children: ReactNode }) => <div role="group">{children}</div>,
  DropdownMenuItem: ({ children, onSelect }: { children: React.ReactNode; onSelect?: () => void }) => <button role="menuitem" onClick={onSelect}>{children}</button>,
}))

afterEach(() => { cleanup(); vi.useRealTimers() })

const makeRow = (id: string, status: CreatorSpaceSubmissionView['status']): CreatorSpaceSubmissionView => ({
  id,
  submissionCode: `FR-001-${id}`,
  creatorProfileId: 'creator-profile',
  creatorName: 'Creator A',
  creatorId: 'creator-a',
  title: `Title ${id}`,
  brand: 'Brand A',
  completedOn: null,
  status,
  revision: 2,
  latestSequence: 3,
  driveUrl: 'https://drive.google.com/file/d/abcdefgh/view',
  linkedContentId: null,
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  paidAt: null,
  paidByName: null,
  followers: [{ kind: 'creator', id: 'creator-a', name: 'Creator A' }],
  unreadDiscussionAuthors: [{ kind: 'creator', id: 'creator-a', name: 'Creator A', count: 2, firstUnreadRevisionId: `revision-${id}` }],
})

const rows = [makeRow('need', 'need_review'), makeRow('revise', 'rejected'), makeRow('approve', 'approved')]

describe('Creator Space compact Kanban', () => {
  it('renders all three actual status columns, labels legacy rejected as Need Revise, and shows empty states', () => {
    render(<CreatorSpaceKanban rows={rows} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    expect(screen.getByRole('region', { name: 'Need Review · 1' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Need Revise · 1' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Approve · 1' })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Need Revise · 1' })).getAllByText('Need Revise')).toHaveLength(2)

    cleanup()
    render(<CreatorSpaceKanban rows={[]} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    expect(screen.getAllByText('Belum ada kiriman.')).toHaveLength(3)
  })

  it('makes sortable items and columns disabled and retains one-way keyboard/pointer card selection only', () => {
    const onSelect = vi.fn()
    render(<CreatorSpaceKanban rows={rows} selectedId="need" onSelect={onSelect} onHistory={vi.fn()} />)
    const needReview = screen.getByRole('region', { name: 'Need Review · 1' })
    const item = needReview.querySelector('[data-slot="kanban-item"]')
    expect(needReview.getAttribute('data-disabled')).toBe('true')
    expect(item?.getAttribute('data-disabled')).toBe('true')
    expect(needReview.querySelector('[data-slot="kanban-item-handle"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Pilih kiriman FR-001-need' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Pilih kiriman FR-001-revise' }))
    expect(onSelect).toHaveBeenCalledWith('revise')
    expect(onSelect).toHaveBeenCalledTimes(1)
    fireEvent.click(needReview.querySelector('[data-creator-space-kanban-selected]')!)
    expect(onSelect).toHaveBeenLastCalledWith('need')
    expect(onSelect).toHaveBeenCalledTimes(2)
  })

  it('routes unread actions without a three-dot history menu', async () => {
    const onOpenDiscussion = vi.fn()
    const onHistory = vi.fn()
    render(<CreatorSpaceKanban rows={rows} selectedId={null} onSelect={vi.fn()} onHistory={onHistory} onOpenDiscussion={onOpenDiscussion} />)
    fireEvent.click(screen.getByRole('button', { name: 'Buka diskusi FR-001-need, 2 pesan belum dibaca' }))
    expect(onOpenDiscussion).toHaveBeenCalledWith(expect.objectContaining({ id: 'need' }))

    expect(screen.queryByRole('button', { name: 'Aksi FR-001-need' })).toBeNull()
    expect(onHistory).not.toHaveBeenCalled()
    expect(screen.getAllByText('Version 3')).toHaveLength(3)
  })

  it('rotates one approved status badge every five seconds and keeps other statuses fixed', () => {
    vi.useFakeTimers()
    render(<CreatorSpaceKanban rows={rows} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    const review = within(screen.getByRole('region', { name: 'Need Review · 1' }))
    expect(review.queryByText('Ready To Pay')).toBeNull()
    expect(review.queryByText('Add to Library')).toBeNull()
    const approved = within(screen.getByRole('region', { name: 'Approve · 1' }))
    expect(approved.getByText('Ready To Pay')).toBeTruthy()
    expect(approved.queryByText('Add to Library')).toBeNull()
    act(() => vi.advanceTimersByTime(5000))
    expect(approved.getByText('Add to Library')).toBeTruthy()
    expect(approved.queryByText('Ready To Pay')).toBeNull()
    act(() => vi.advanceTimersByTime(5000))
    expect(approved.getByText('Ready To Pay')).toBeTruthy()
    expect(review.getByRole('button', { name: 'Buka diskusi FR-001-need, 2 pesan belum dibaca' }).className).toContain('text-destructive')
    expect(review.queryByText('Title need')).toBeNull()
  })

  it('applies the mobile status filter without introducing a horizontal board width', () => {
    render(<CreatorSpaceKanban rows={rows} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    const filter = screen.getByRole('radiogroup', { name: 'Filter status Kanban' })
    fireEvent.click(within(filter).getByRole('radio', { name: 'Need Revise' }))
    const reviseColumn = screen.getByRole('region', { name: 'Need Revise · 1' })
    expect(reviseColumn.className).not.toContain('hidden')
    expect(screen.getByRole('region', { name: 'Need Review · 1' }).className).toContain('hidden')
    const board = document.querySelector('[data-slot="kanban-board"]')
    expect(board?.className).toContain('grid-cols-1')
    expect(board?.className).toContain('overflow-x-hidden')
  })
})
