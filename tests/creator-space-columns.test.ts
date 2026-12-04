import { isValidElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { creatorSpaceColumns } from '@/components/creator-space-columns'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'

describe('shared Creator Space columns', () => {
  const row: CreatorSpaceSubmissionView = { id: 'owner-item', submissionCode: 'FR-001-0001', creatorProfileId: 'owner', creatorName: 'Creator', creatorId: 'c', title: 'Work', brand: 'Brand', completedOn: '2026-10-01', status: 'approved', revision: 1, latestSequence: 1, driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view', linkedContentId: 'library-id', paidAt: null, paidByName: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' }
  it('hides the library column and keeps payment read-only for creators', () => {
    const common = { onSelect: vi.fn(), onHistory: vi.fn() }
    const owner = creatorSpaceColumns({ ...common, owner: true, onPayment: vi.fn() })
    const staff = creatorSpaceColumns({ ...common, onReview: vi.fn(), onPayment: vi.fn(), onRegister: vi.fn() })
    expect(owner.map((column) => column.id)).toEqual(staff.filter(column => column.id !== 'library' && column.id !== 'creator').map((column) => column.id))
    expect(owner.map((column) => column.id)).toEqual(['status', 'code', 'brand', 'started', 'completed', 'payment', 'actions'])
    for (const id of ['status', 'payment']) {
      const column = owner.find((item) => item.id === id)!
      const cell = column.cell
      if (typeof cell !== 'function') throw new Error('Expected cell renderer')
      const html = renderToStaticMarkup(cell({ row: { original: row } } as Parameters<typeof cell>[0]))
      expect(html).not.toContain('/content?')
      expect(html).not.toContain('dropdown-menu-trigger')
      expect(html).not.toContain('Add to Library')
    }
  })
  it('renders Add to Library as a tinted ReUI badge action', () => {
    const cell = creatorSpaceColumns({ onSelect: vi.fn(), onHistory: vi.fn(), onRegister: vi.fn() }).find(column => column.id === 'library')!.cell
    if (typeof cell !== 'function') throw new Error('Expected cell renderer')
    const html = renderToStaticMarkup(cell({ row: { original: { ...row, linkedContentId: null } } } as Parameters<typeof cell>[0]))
    expect(html).toContain('Add to Library')
    expect(html).toContain('data-slot="badge"')
    expect(html).toContain('bg-info/10')
  })
  it('labels the library column Sync To Library without typo', () => {
    const header = creatorSpaceColumns({ onSelect: vi.fn(), onHistory: vi.fn() }).find(column => column.id === 'library')?.header
    if (typeof header !== 'function') throw new Error('Expected header renderer')
    const element = header({ column: {} } as Parameters<typeof header>[0])
    expect(isValidElement<{ title?: string }>(element)).toBe(true)
    if (isValidElement<{ title?: string }>(element)) {
      expect(element.props.title).toBe('Sync To Library')
    }
  })
  it('renders unread counts as separate actions without changing review status', () => {
    const columns = creatorSpaceColumns({ onSelect: vi.fn(), onHistory: vi.fn(), onOpenDiscussion: vi.fn(), owner: true })
    expect(columns.some(column => column.id === 'followers')).toBe(false)
    expect(columns.find(column => column.id === 'status')).toMatchObject({ size: 132, minSize: 120, enableResizing: true })
    for (const id of ['status']) {
      const cell = columns.find((column) => column.id === id)!.cell
      if (typeof cell !== 'function') throw new Error('Expected cell renderer')
      const html = renderToStaticMarkup(cell({ row: { original: { ...row, unreadDiscussionCount: 3, followers: [{kind:'creator',id:'owner',name:'Creator'}], unreadDiscussionAuthors: [{kind:'creator',id:'owner',name:'Creator',count:3,firstUnreadRevisionId:'revision'}] } } } as Parameters<typeof cell>[0]))
      expect(html).toContain('Approve')
      expect(html).toContain('Buka diskusi FR-001-0001, 3 pesan belum dibaca')
      expect(html).toContain('bg-destructive text-white')
      expect(html).toContain('lucide-message-circle')
      expect(html).toContain('absolute -top-1 -right-1')
      expect(html).not.toContain('flex-wrap')
    }
  })
})
