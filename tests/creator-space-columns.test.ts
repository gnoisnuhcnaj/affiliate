import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { creatorSpaceColumns } from '@/components/creator-space-columns'
import type { FreelanceSubmissionView } from '@/lib/freelance-types'

describe('shared Creator Space columns', () => {
  const row: FreelanceSubmissionView = { id: 'owner-item', submissionCode: 'FR-001-0001', freelancerProfileId: 'owner', freelancerName: 'Creator', creatorId: 'c', title: 'Work', brand: 'Brand', completedOn: '2026-10-01', status: 'approved', revision: 1, latestSequence: 1, driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view', linkedContentId: 'library-id', paidAt: null, paidByName: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' }
  it('keeps column order identical while withholding staff actions and dashboard links from owners', () => {
    const common = { onSelect: vi.fn(), onHistory: vi.fn() }
    const owner = creatorSpaceColumns({ ...common, owner: true })
    const staff = creatorSpaceColumns({ ...common, onReview: vi.fn(), onPayment: vi.fn(), onRegister: vi.fn() })
    expect(owner.map((column) => column.id)).toEqual(staff.map((column) => column.id))
    expect(owner.map((column) => column.id)).toEqual(['discussion', 'status', 'code', 'followers', 'creator', 'brand', 'started', 'completed', 'history', 'payment', 'library'])
    for (const id of ['status', 'payment', 'library']) {
      const column = owner.find((item) => item.id === id)!
      const cell = column.cell
      if (typeof cell !== 'function') throw new Error('Expected cell renderer')
      const html = renderToStaticMarkup(cell({ row: { original: row } } as Parameters<typeof cell>[0]))
      expect(html).not.toContain('/content?')
      expect(html).not.toContain('dropdown-menu-trigger')
      expect(html).not.toContain('Add to Library')
    }
  })
  it('renders unread counts as separate actions without changing review status', () => {
    const columns = creatorSpaceColumns({ onSelect: vi.fn(), onHistory: vi.fn(), onOpenDiscussion: vi.fn(), owner: true })
    for (const id of ['discussion', 'status']) {
      const cell = columns.find((column) => column.id === id)!.cell
      if (typeof cell !== 'function') throw new Error('Expected cell renderer')
      const html = renderToStaticMarkup(cell({ row: { original: { ...row, unreadDiscussionCount: 3 } } } as Parameters<typeof cell>[0]))
      expect(html).toContain(id === 'discussion' ? '3 baru' : '3 pesan baru')
      if (id === 'status') expect(html).toContain('Approve')
    }
  })
})
