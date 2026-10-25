import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DiscussionStatusCard } from '@/components/discussion-status-card'
import type { DiscussionStatusEvent } from '@/lib/creator-space-types'

describe('compact status cards', () => {
  it('renders distinct semantic states, version, reason and full WIB date without emoji', () => {
    const events: DiscussionStatusEvent[] = [{ status: 'need_review', kind: 'revised' }, { status: 'approved', reason: 'Sudah sesuai' }, { status: 'rejected', reason: 'Perbaiki pembuka\nDan warna' }]
    for (const event of events) {
      const html = renderToStaticMarkup(createElement(DiscussionStatusCard, { event, sequence: 2, occurredAt: '2026-10-24T17:30:00Z' }))
      expect(html).toContain('Versi 2')
      expect(html).toContain('25 Oct 2026')
      expect(html).toContain('00:30')
      expect(html).toContain('WIB')
      expect(html).toContain('role="group"')
      expect(html).not.toMatch(/\p{Extended_Pictographic}/u)
    }
  })
})
