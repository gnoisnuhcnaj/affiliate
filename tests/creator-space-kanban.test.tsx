// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpaceKanban } from '@/components/creator-space-kanban'

vi.mock('motion/react', () => ({ useReducedMotion: () => true }))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => <span data-testid="border-trail" /> }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'creator-space-test-theme' } }))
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
  it('renders all three actual status columns, labels legacy rejected as Revise, and shows empty states', () => {
    render(<CreatorSpaceKanban rows={rows} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    expect(screen.getByRole('region', { name: 'Review · 1' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Revise · 1' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Approve · 1' })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Revise · 1' })).getAllByText('Revise')).toHaveLength(2)

    cleanup()
    render(<CreatorSpaceKanban rows={[]} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    expect(screen.getAllByText('Belum ada kiriman.')).toHaveLength(3)
  })

  it('makes sortable items and columns disabled and retains one-way keyboard/pointer card selection only', () => {
    const onSelect = vi.fn()
    render(<CreatorSpaceKanban rows={rows} selectedId="need" onSelect={onSelect} onHistory={vi.fn()} />)
    const needReview = screen.getByRole('region', { name: 'Review · 1' })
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
    const review = within(screen.getByRole('region', { name: 'Review · 1' }))
    expect(review.queryByText('Ready To Pay')).toBeNull()
    expect(review.queryByText('Add to Library')).toBeNull()
    const approved = within(screen.getByRole('region', { name: 'Approve · 1' }))
    expect(approved.getByText('Ready To Pay')).toBeTruthy()
    expect(approved.queryByText('Add to Library')).toBeNull()
    act(() => vi.advanceTimersByTime(5000))
    expect(approved.getByText('Add to Library')).toBeTruthy()
    expect(approved.getByText('Add to Library').closest('[data-slot="badge"]')?.className).toContain('bg-info/10')
    expect(approved.queryByText('Ready To Pay')).toBeNull()
    act(() => vi.advanceTimersByTime(5000))
    expect(approved.getByText('Ready To Pay')).toBeTruthy()
    expect(review.getByRole('button', { name: 'Buka diskusi FR-001-need, 2 pesan belum dibaca' }).className).toContain('text-destructive')
    expect(review.queryByText('Title need')).toBeNull()
  })

  it('uses only the shared filters and preserves mobile single-column no-overflow layout', () => {
    render(<CreatorSpaceKanban rows={rows} selectedId={null} onSelect={vi.fn()} onHistory={vi.fn()} />)
    expect(screen.queryByRole('radiogroup', { name: 'Filter status Kanban' })).toBeNull()
    expect(screen.getAllByRole('region')).toHaveLength(3)
    const board = document.querySelector('[data-slot="kanban-board"]')
    expect(board?.className).toContain('grid-cols-1')
    expect(board?.className).toContain('overflow-x-hidden')
    for (const column of screen.getAllByRole('region')) {
      expect(column.className).toContain('md:h-full')
    }
  })

  it('removes the Kanban column frame on mobile without changing submission card framing', () => {
    render(<CreatorSpaceKanban rows={rows} selectedId="need" onSelect={vi.fn()} onHistory={vi.fn()} />)
    const columnFrame = screen.getByRole('region', { name: 'Review · 1' }).querySelector('[data-slot="card"]')
    const submissionCard = screen.getByRole('button', { name: 'Pilih kiriman FR-001-need' }).closest('[data-creator-space-kanban-selected]')
    expect(columnFrame?.className).toContain('max-md:border-0')
    expect(columnFrame?.className).toContain('md:h-full')
    expect(submissionCard?.className).toContain('border border-border')
    expect(submissionCard?.getAttribute('data-creator-space-kanban-selected')).toBe('')
    expect(submissionCard?.querySelector('[aria-hidden="true"]')).toBeTruthy()
  })
})
