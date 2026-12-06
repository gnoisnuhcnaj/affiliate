import type { StaffRole } from '@/db/schema'
import { businessDateToday } from './day-window'
import { hasPagePermission, type PagePermissions } from './pages'
import type { OverviewCoverage } from './overview-coverage'

export type OverviewRange = 'today' | '7d' | '30d'

export interface OverviewPeriod {
  range: OverviewRange
  label: string
  startDate: string
  endDate: string
}

export interface OverviewPermissions {
  content: boolean
  uploaded: boolean
  creatorSpace: boolean
  creatorLibrary: boolean
  accounts: boolean
  autoComment: boolean
}

export interface OverviewDayCount {
  date: string
  count: number
}

export interface OverviewPlatformCount {
  platform: string
  label: string
  count: number
  known: boolean
}

export interface OverviewPublicationIssues {
  failedCount: number
  unknownCount: number
  firstContentId: string | null
}

export interface OverviewMobileFarm {
  onlineDevicesCount: number
  totalDevicesCount: number
  scheduledUpcomingCount: number
  completedTodayCount: number
  issuesTodayCount: number
  readyToCartCount: number
  brokenAccountSlotsCount?: number
  devicesNeedingAttentionCount?: number
}

export interface OverviewData {
  generatedAt: string
  period: OverviewPeriod
  permissions: OverviewPermissions
  coverage?: OverviewCoverage
  content?: { newCount: number }
  uploads?: {
    count: number
    uniqueContentCount: number
    daily: OverviewDayCount[]
    byPlatform: OverviewPlatformCount[]
    publicationIssues?: OverviewPublicationIssues
    incompleteTikTokCartCount: number
  }
  creatorSpace?: {
    needReviewCount: number
    oldestNeedReviewSubmittedAt: string | null
    approvedUnpaidCount: number
    approvedUnlinkedCount?: number
  }
  accounts?: {
    connections: {
      connectedCount: number
      disconnectedCount: number
      wrongAccountCount: number
      uncheckedCount: number
      oldestCheckedAt: string | null
    }
  }
  agent?: {
    commentsToday: number
    pendingTasks: number
    failedTasks: number
    lastHeartbeatAt: string | null
    heartbeatRecent: boolean
  }
  mobileFarm?: OverviewMobileFarm
}

export interface OverviewMember {
  role: StaffRole
  allowedPages: string[] | null
  pagePermissions?: PagePermissions | null
  accountLevel?: 'founder' | 'admin' | 'user'
}

const RANGE_LABELS: Record<OverviewRange, string> = {
  today: 'Hari ini',
  '7d': '7 hari terakhir',
  '30d': '30 hari terakhir',
}

const RANGE_DAYS: Record<OverviewRange, number> = {
  today: 1,
  '7d': 7,
  '30d': 30,
}

export function getOverviewPeriod(range: OverviewRange, now: Date = new Date()): OverviewPeriod {
  const endDate = businessDateToday(now)
  const [year, month, day] = endDate.split('-').map(Number)
  const start = new Date(Date.UTC(year, month - 1, day - (RANGE_DAYS[range] - 1)))
  const startDate = start.toISOString().slice(0, 10)
  return { range, label: RANGE_LABELS[range], startDate, endDate }
}

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/** Inclusive YYYY-MM-DD keys, independent of the host machine timezone. */
export function overviewPeriodDates(period: OverviewPeriod): string[] {
  const dates: string[] = []
  for (let date = period.startDate; date <= period.endDate; date = shiftDate(date, 1)) {
    dates.push(date)
  }
  return dates
}

export function deriveOverviewPermissions(member: OverviewMember): OverviewPermissions {
  const content = hasPagePermission(member, '/content', 'view')
  const creatorSpace = hasPagePermission(member, '/creator-space', 'view')
  return {
    content,
    uploaded: hasPagePermission(member, '/uploaded', 'view'),
    creatorSpace,
    creatorLibrary: hasPagePermission(member, '/content', 'edit') && hasPagePermission(member, '/creator-space', 'manage'),
    accounts: hasPagePermission(member, '/accounts', 'view'),
    autoComment: hasPagePermission(member, '/auto-comment', 'view'),
  }
}

