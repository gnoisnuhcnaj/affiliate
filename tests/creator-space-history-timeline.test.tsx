import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CreatorSpaceHistoryTimeline, type CreatorSpaceHistory } from '@/components/creator-space-history-timeline'

describe('Creator Space history timeline', () => {
  it('renders chronological event summaries and dates without link or reason text', () => {
    const history: CreatorSpaceHistory = {
      submission: { paidAt: '2026-10-24T10:00:00Z', paidByName: 'Finance Staff' },
      revisions: [
        { id: 'r2', sequence: 2, driveUrl: 'https://drive.google.com/file/d/second/view', submittedAt: '2026-10-23T10:00:00Z' },
        { id: 'r1', sequence: 1, driveUrl: 'https://drive.google.com/file/d/first/view', submittedAt: '2026-10-21T10:00:00Z' },
      ],
      reviews: [
        { id: 'approve', revisionId: 'r2', decision: 'approved', reason: null, reviewerName: 'Reviewer B', occurredAt: '2026-10-23T11:00:00Z' },
        { id: 'revise', revisionId: 'r1', decision: 'rejected', reason: 'Perbaiki pencahayaan\nGunakan latar terang', reviewerName: 'Reviewer A', occurredAt: '2026-10-22T10:00:00Z' },
      ],
    }
    const html = renderToStaticMarkup(<CreatorSpaceHistoryTimeline history={history} />)
    expect(html.match(/data-slot="timeline-item"/g)).toHaveLength(5)
    expect(html.indexOf('Versi 1')).toBeLessThan(html.indexOf('Reviewer A'))
    expect(html.indexOf('Reviewer A')).toBeLessThan(html.indexOf('Versi 2'))
    expect(html.indexOf('Reviewer B')).toBeLessThan(html.indexOf('Finance Staff'))
    expect(html).toContain('meminta revisi untuk')
    expect(html).toContain('menyetujui')
    expect(html).not.toContain('Perbaiki pencahayaan')
    expect(html).not.toContain('drive.google.com')
    expect(html).toContain('dateTime="2026-10-21T10:00:00Z"')
    expect(html).toContain('Paid')
  })

  it('includes persisted subscriptions and Library milestones in time order', () => {
    const html = renderToStaticMarkup(<CreatorSpaceHistoryTimeline history={{ submission: { paidAt: null, paidByName: null }, revisions: [], reviews: [], subscriptions: [{ staffId: 'staff', name: 'Staff Baru', occurredAt: '2026-10-21T10:00:00Z' }], library: [{ contentId: 'content', occurredAt: '2026-10-22T10:00:00Z' }] }} />)
    expect(html.match(/data-slot="timeline-item"/g)).toHaveLength(2)
    expect(html).toContain('mulai mengikuti')
    expect(html).toContain('ditambahkan ke')
    expect(html.indexOf('Staff Baru')).toBeLessThan(html.indexOf('Library'))
  })

  it('renders an empty history without inventing payment events', () => {
    const html = renderToStaticMarkup(<CreatorSpaceHistoryTimeline history={{ submission: { paidAt: null, paidByName: null }, revisions: [], reviews: [] }} />)
    expect(html).toContain('Belum ada riwayat kiriman.')
    expect(html).not.toContain('Paid')
  })
})
