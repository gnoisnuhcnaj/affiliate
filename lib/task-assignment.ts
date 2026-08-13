export const STALE_ASSIGNED_MS = 60 * 60 * 1000 // 1 hour

export interface AccountUsage {
  id: string
  dailyLimit: number
  usedToday: number
}

/**
 * Pick the active account with the most remaining daily capacity.
 * Returns null when every account reached its daily limit.
 */
export function pickAccount(accounts: AccountUsage[]): string | null {
  let best: AccountUsage | null = null
  let bestRemaining = 0
  for (const account of accounts) {
    const remaining = account.dailyLimit - account.usedToday
    if (remaining <= 0) continue
    if (best === null || remaining > bestRemaining) {
      best = account
      bestRemaining = remaining
    }
  }
  return best ? best.id : null
}

/**
 * A task stuck in 'assigned' for more than STALE_ASSIGNED_MS
 * (e.g. agent crashed after fetching) must go back to pending.
 */
export function isStaleAssigned(assignedAt: string | null, now: Date = new Date()): boolean {
  if (!assignedAt) return false
  return now.getTime() - new Date(assignedAt).getTime() > STALE_ASSIGNED_MS
}
