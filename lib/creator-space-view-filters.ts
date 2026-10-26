import {
  creatorSpacePaymentLabel,
  type CreatorSpaceStatus,
  type CreatorSpaceSubmissionView,
} from './creator-space-types'

export type CreatorSpaceViewFilter = 'all' | CreatorSpaceStatus | 'ready_to_pay' | 'paid' | 'add_to_library'

export const CREATOR_SPACE_VIEW_FILTER_LABELS: Record<CreatorSpaceViewFilter, string> = {
  all: 'Semua status',
  need_review: 'Need Review',
  rejected: 'Need Revise',
  approved: 'Approve',
  ready_to_pay: 'Ready To Pay',
  paid: 'PAID',
  add_to_library: 'Add to Library',
}

export function matchesCreatorSpaceViewFilter(
  row: CreatorSpaceSubmissionView,
  filter: CreatorSpaceViewFilter,
): boolean {
  if (filter === 'all') return true
  if (filter === 'need_review' || filter === 'rejected' || filter === 'approved') {
    return row.status === filter
  }
  if (filter === 'ready_to_pay') return creatorSpacePaymentLabel(row) === 'Ready To Pay'
  if (filter === 'paid') return creatorSpacePaymentLabel(row) === 'PAID'
  return row.status === 'approved' && row.linkedContentId === null
}

export const CREATOR_SPACE_STATUS_FILTERS: CreatorSpaceViewFilter[] = [
  'all',
  'need_review',
  'rejected',
  'approved',
]

export const CREATOR_SPACE_STAFF_FILTERS: CreatorSpaceViewFilter[] = [
  ...CREATOR_SPACE_STATUS_FILTERS,
  'ready_to_pay',
  'paid',
  'add_to_library',
]
