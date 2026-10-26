import { describe, expect, it } from 'vitest'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import type { CreatorSpaceViewFilter } from '@/lib/creator-space-view-filters'
import {
  matchesCreatorSpaceViewFilter,
  matchesCreatorSpaceViewFilters,
  toggleCreatorSpaceViewFilter,
} from '@/lib/creator-space-view-filters'

const makeRow = (
  status: CreatorSpaceSubmissionView['status'],
  paidAt: string | null,
  linkedContentId: string | null,
): CreatorSpaceSubmissionView => ({
  id: `${status}:${paidAt ? 'paid' : 'unpaid'}:${linkedContentId ? 'linked' : 'unlinked'}`,
  submissionCode: 'FR-001-0001',
  creatorProfileId: 'creator-profile',
  creatorName: 'Creator',
  creatorId: 'creator',
  title: 'Sample',
  brand: 'Brand',
  completedOn: null,
  status,
  revision: 1,
  latestSequence: 1,
  driveUrl: 'https://drive.google.com/file/d/abcdefgh/view',
  linkedContentId,
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  paidAt,
  paidByName: null,
})

const rows = [
  makeRow('need_review', null, null),
  makeRow('rejected', null, null),
  makeRow('approved', null, null),
  makeRow('approved', '2026-10-25T00:00:00.000Z', null),
  makeRow('approved', '2026-10-25T00:00:00.000Z', 'content-1'),
]

describe('Creator Space shared view filters', () => {
  it('keeps status tabs exact and exposes the staff workflow filters', async () => {
    const { CREATOR_SPACE_STAFF_FILTERS, CREATOR_SPACE_VIEW_FILTER_LABELS } = await import('@/lib/creator-space-view-filters')
    expect(CREATOR_SPACE_STAFF_FILTERS).toEqual([
      'all', 'need_review', 'rejected', 'approved', 'ready_to_pay', 'paid', 'add_to_library',
    ])
    expect(CREATOR_SPACE_VIEW_FILTER_LABELS.rejected).toBe('Need Revise')
    expect(CREATOR_SPACE_VIEW_FILTER_LABELS.add_to_library).toBe('Add to Library')
  })

  it('filters ready payment, paid, and approved unlinked rows precisely', () => {
    expect(rows.filter((row) => matchesCreatorSpaceViewFilter(row, 'ready_to_pay'))).toHaveLength(1)
    expect(rows.filter((row) => matchesCreatorSpaceViewFilter(row, 'paid'))).toHaveLength(2)
    expect(rows.filter((row) => matchesCreatorSpaceViewFilter(row, 'add_to_library'))).toHaveLength(2)
    expect(rows.filter((row) => matchesCreatorSpaceViewFilter(row, 'rejected'))).toEqual([rows[1]])
    expect(rows.filter((row) => matchesCreatorSpaceViewFilter(row, 'all'))).toHaveLength(rows.length)
  })

  it('matches selected filters with OR semantics and clears them with All', () => {
    const selected: CreatorSpaceViewFilter[] = ['need_review', 'rejected']
    expect(rows.filter((row) => matchesCreatorSpaceViewFilters(row, selected))).toEqual(rows.slice(0, 2))
    expect(rows.filter((row) => matchesCreatorSpaceViewFilters(row, []))).toHaveLength(rows.length)
    expect(rows.filter((row) => matchesCreatorSpaceViewFilters(row, ['all', 'rejected']))).toHaveLength(rows.length)
    expect(toggleCreatorSpaceViewFilter(selected, 'all')).toEqual([])
    expect(toggleCreatorSpaceViewFilter(selected, 'rejected')).toEqual(['need_review'])
    expect(toggleCreatorSpaceViewFilter([], 'need_review')).toEqual(['need_review'])
  })

  it('combines payment/library filters as OR selections', () => {
    expect(rows.filter((row) => matchesCreatorSpaceViewFilters(row, ['paid', 'add_to_library']))).toEqual(rows.slice(2))
  })
})
