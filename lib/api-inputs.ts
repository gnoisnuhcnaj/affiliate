import { safeHttpUrl } from './api-hunts'
import type { HuntReport } from './api-hunts'
import type { PostingReport } from './api-postings'

/**
 * Shared input parsers for the agent-facing endpoints (REST routes under
 * app/api/agent/ AND the MCP tool dispatch). Extracted from the route
 * handlers so both interfaces validate through ONE code path — the error
 * strings, truncation caps, and the postedAt UTC normalization are part of
 * the agent contract (daily-quota math relies on lexicographic compare of
 * normalized ISO timestamps).
 *
 * Port rules: statement-for-statement ports of the former route bodies.
 * Do not "fix" quirks here — e.g. hunts passes postedAt through raw while
 * postings normalizes it; that asymmetry is deliberate history, recorded in
 * docs/adr/0005-mcp-server.md.
 */

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

/** postings route body → PostingReport, or the exact REST 400 error string. */
export function parsePostingsInput(body: unknown): Parsed<PostingReport> {
  const b = (body ?? {}) as Record<string, unknown>
  if (!b.taskId || !b.commentPermalink || !b.captionUsed || !b.postedAt) {
    return {
      ok: false,
      error: 'taskId, commentPermalink, captionUsed, postedAt are required',
    }
  }
  // Normalize to UTC ISO: daily-limit math and ordering rely on lexicographic
  // comparison of postedAt, so raw agent strings with offsets break the quota.
  const postedAt = new Date(b.postedAt as string)
  if (Number.isNaN(postedAt.getTime())) {
    return { ok: false, error: 'postedAt harus timestamp yang valid' }
  }
  const commentPermalink = String(b.commentPermalink).slice(0, 500)
  const captionUsed = String(b.captionUsed).slice(0, 5000)
  if (!safeHttpUrl(commentPermalink)) {
    return { ok: false, error: 'commentPermalink harus URL http(s) yang valid' }
  }

  return {
    ok: true,
    value: {
      taskId: b.taskId as string,
      commentPermalink,
      captionUsed,
      postedAt: postedAt.toISOString(),
      targetSnapshot: b.targetSnapshot,
    },
  }
}

/** hunts route body → HuntReport, or the exact REST 400 error string. */
export function parseHuntsInput(body: unknown): Parsed<HuntReport> {
  const b = (body ?? {}) as Record<string, unknown>
  if (!b.postUrl || !b.authorUsername) {
    return { ok: false, error: 'postUrl and authorUsername are required' }
  }
  // Stored-XSS gate: only http(s) URLs are stored (rendered as hrefs in the UI).
  const postUrl = safeHttpUrl(b.postUrl)
  if (!postUrl) {
    return { ok: false, error: 'postUrl harus URL http(s) yang valid' }
  }

  const metrics = b.metrics as HuntReport['metrics'] | undefined
  return {
    ok: true,
    value: {
      postUrl,
      authorUsername: String(b.authorUsername).slice(0, 100),
      postText: typeof b.postText === 'string' ? b.postText.slice(0, 5000) : undefined,
      // Deliberate quirk preserved from the REST route: hunts postedAt is NOT
      // normalized (unlike postings). See ADR-0005 before changing this.
      postedAt: typeof b.postedAt === 'string' ? b.postedAt : undefined,
      metrics,
    },
  }
}

/** failed route body → failure reason, defaulting like the route does. */
export function parseFailReason(body: unknown): string {
  const reason = (body as Record<string, unknown> | null)?.reason
  return typeof reason === 'string' ? reason : 'unknown error'
}
