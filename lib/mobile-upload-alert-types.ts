/**
 * Client-safe types and pure helpers for dashboard upload failure notifications,
 * badge counters, and status-gagal filtering.
 */

export interface UploadFailureAlertItem {
  alertKey: string
  stageId: string
  queueId: string
  contentId: string
  contentCode: string | null
  platform: string
  accountUsername: string
  status: 'failed' | 'unknown'
  attemptNumber: number
  providerId: string | null
  deviceName: string | null
  deviceSlotNumber: 1 | 2 | null
  failureCode: string | null
  failureMessage: string
  failureScreenshotKey: string | null
  failedAt: string
}

export interface UploadFailureAlertsPayload {
  totalCount: number
  contentIds: string[]
  items: UploadFailureAlertItem[]
}

/** Stable identifier for one distinct failure/uncertain occurrence on a stage. */
export function buildFailureAlertKey(input: {
  stageId: string
  attemptNumber: number
  status: string
  updatedAt: string
}): string {
  return `${input.stageId}:${input.attemptNumber}:${input.status}:${input.updatedAt}`
}

/**
 * Collect every `contentId` that currently has at least one `failed` or `unknown`
 * publication stage across Workspace rows.
 */
export function collectIssueContentIds(
  rows: ReadonlyArray<{
    id?: string
    contentId?: string
    status?: string
    overall?: { tone: string }
    stages?: ReadonlyArray<{ status: string }>
  }>,
  contentIdByRowId?: ReadonlyMap<string, string>,
): Set<string> {
  const result = new Set<string>()
  for (const row of rows) {
    const hasIssue =
      row.overall?.tone === 'failed' ||
      row.overall?.tone === 'unknown' ||
      row.status === 'failed' ||
      row.stages?.some((stage) => stage.status === 'failed' || stage.status === 'unknown') === true
    if (!hasIssue) continue
    const contentId = row.contentId ?? (row.id ? contentIdByRowId?.get(row.id) : undefined)
    if (contentId) result.add(contentId)
  }
  return result
}

/**
 * Compare active server failure alerts against the browser session's seen set.
 *
 * On the initial page-load baseline (`isInitialBaseline === true`), existing
 * failures are recorded silently without emitting toasts so reloading the tab
 * never floods the operator with historical alerts. Subsequent polls emit toasts
 * strictly for newly arrived `alertKey`s.
 */
export function diffUnseenFailureAlerts(
  previousSeen: ReadonlySet<string>,
  incoming: readonly UploadFailureAlertItem[],
  isInitialBaseline: boolean,
): {
  toNotify: UploadFailureAlertItem[]
  nextSeen: Set<string>
  changed: boolean
} {
  const incomingKeys = new Set(incoming.map((item) => item.alertKey))
  const nextSeen = new Set<string>(previousSeen)

  if (isInitialBaseline) {
    for (const key of incomingKeys) nextSeen.add(key)
    return {
      toNotify: [],
      nextSeen,
      changed: incomingKeys.size > 0,
    }
  }

  const toNotify: UploadFailureAlertItem[] = []
  let changed = false

  for (const item of incoming) {
    if (!previousSeen.has(item.alertKey)) {
      toNotify.push(item)
      nextSeen.add(item.alertKey)
      changed = true
    }
  }

  // Also detect when an older alert resolved/disappeared so open workspaces can refresh badges.
  if (!changed) {
    for (const oldKey of previousSeen) {
      if (!incomingKeys.has(oldKey)) {
        changed = true
        break
      }
    }
  }

  // Keep memory bounded while retaining active keys.
  if (nextSeen.size > 500) {
    const trimmed = new Set<string>(incomingKeys)
    for (const key of nextSeen) {
      if (trimmed.size >= 500) break
      trimmed.add(key)
    }
    return { toNotify, nextSeen: trimmed, changed }
  }

  return { toNotify, nextSeen, changed }
}
