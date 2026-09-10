import type { QueueStatus } from './auto-schedule'
import type { StageKind, StageStatus } from './publication-stages'

/**
 * Project per-stage progress back onto the queue row's four legacy statuses.
 *
 * The old single status still has consumers — the list filters and the deletion
 * guard — so it is derived rather than stored. Deriving it keeps one source of
 * truth: the row can never claim "completed" while a stage is still owed.
 */
export function computeOverallStatus(
  kinds: StageKind[],
  stages: Array<{ kind: StageKind; status: StageStatus }>,
): QueueStatus {
  const applicable = stages.filter((s) => kinds.includes(s.kind) && s.status !== 'not_applicable')
  if (applicable.length === 0) return 'pending'

  if (applicable.some((s) => s.status === 'unknown' || s.status === 'legacy_unverified')) return 'progress'
  if (applicable.some((s) => s.status === 'submitting' || s.status === 'progress')) return 'progress'
  if (applicable.some((s) => s.status === 'failed')) {
    // A failed comment after a successful post is still outstanding work, and
    // reporting the row as simply failed would invite reposting the main one.
    const main = applicable.find((s) => s.kind === 'main')
    return main && main.status === 'completed' ? 'progress' : 'failed'
  }
  const finished = applicable.every((s) => s.status === 'completed')
  if (finished) return 'completed'
  // Partly done — e.g. the main post is out and its comment is still owed. This
  // must read as outstanding work, because the row still owns real publications.
  return applicable.some((s) => s.status === 'completed') ? 'progress' : 'pending'
}
