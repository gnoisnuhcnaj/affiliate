import {
  creatorSpacePaymentLabel,
  type CreatorSpaceStatus,
  type CreatorSpaceSubmissionView,
} from './creator-space-types'

export type CreatorSpaceViewFilter = 'all' | CreatorSpaceStatus | 'ready_to_pay' | 'paid' | 'add_to_library'

export function parseCreatorSpaceOverviewFilter(
  value: string | string[] | undefined,
): CreatorSpaceViewFilter | undefined {
  if (value === 'need_review' || value === 'ready_to_pay' || value === 'add_to_library') return value
  return undefined
}

export const CREATOR_SPACE_VIEW_FILTER_LABELS: Record<CreatorSpaceViewFilter, string> = {
  all: 'Semua status',
  need_review: 'Review',
  rejected: 'Revise',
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

export function matchesCreatorSpaceViewFilters(
  row: CreatorSpaceSubmissionView,
  filters: readonly CreatorSpaceViewFilter[],
): boolean {
  return filters.length === 0 || filters.includes('all') || filters.some((filter) => matchesCreatorSpaceViewFilter(row, filter))
}
export const CREATOR_SPACE_FILTER_COLORS: Record<CreatorSpaceViewFilter, string> = {
  all: 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15',
  need_review: 'border-warning/30 bg-warning/10 text-warning-foreground hover:bg-warning/15',
  rejected: 'border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15',
  approved: 'border-success/30 bg-success/10 text-success-foreground hover:bg-success/15',
  ready_to_pay: 'border-info/30 bg-info/10 text-info-foreground hover:bg-info/15',
  paid: 'border-success/30 bg-success/10 text-success-foreground hover:bg-success/15',
  add_to_library: 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15',
}

export function toggleCreatorSpaceViewFilter(
  filters: readonly CreatorSpaceViewFilter[],
  filter: CreatorSpaceViewFilter,
): CreatorSpaceViewFilter[] {
  if (filter === 'all') return []
  const selected = filters.filter((value) => value !== 'all')
  return selected.includes(filter)
    ? selected.filter((value) => value !== filter)
    : [...selected, filter]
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
