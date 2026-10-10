/**
 * Content tags: normalisation and the suggestion list.
 *
 * A tag is a free-form label the operator types (2026-10-07). Nothing owns a
 * tag — there is no registry, no id, no rename — so the only rules that matter
 * are the ones applied at the write boundary: what a tag may look like, how
 * duplicates are folded, and how many fit on one Content.
 *
 * Kept out of the API routes so the POST and PATCH paths cannot drift, and out
 * of the components so the picker's suggestion list and the stored value agree
 * by construction.
 */

/**
 * Longest a single tag may be.
 *
 * 64, raised from 32 on 2026-10-07: the first cap was chosen to keep a badge
 * short, and it silently cut real tags mid-word — "Content Marketing | Livou |
 * Cycle Lengkap" (41 chars) was stored as "…| Cycl". Descriptive tags with
 * separators are legitimate, and a limit that quietly changes what the operator
 * typed is worse than a wide badge.
 *
 * Still capped, because the guard exists for the one case that is not a tag at
 * all: a pasted paragraph. 64 fits every descriptive label with room to spare
 * and still refuses a paragraph.
 */
export const TAG_MAX_LENGTH = 64

/** Most tags one Content may carry. The picker shows them as badges in a
 *  wrapping row, so this is a layout limit as much as a data one. */
export const TAG_MAX_COUNT = 12

/**
 * Fold one raw value into a tag, or null when nothing usable is left.
 *
 * Collapses internal whitespace runs to single spaces, because "Promo  Lebaran"
 * and "Promo Lebaran" are the same label to a reader and must not become two
 * suggestions. Truncates rather than rejecting: an over-long paste is better
 * served by a shorter tag than by an error the operator has to decipher.
 */
function toTag(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const collapsed = value.replace(/\s+/g, ' ').trim()
  if (collapsed === '') return null
  return collapsed.slice(0, TAG_MAX_LENGTH)
}

/** Case-insensitive identity of a tag — the key dedupe compares. */
function tagKey(tag: string): string {
  return tag.toLowerCase()
}

/**
 * Normalise a raw value from a request body or form field into the array this
 * app stores.
 *
 * Accepts what the callers actually send: an array (PATCH JSON), a JSON string
 * (POST multipart, where every field is a string), or anything else — junk
 * yields `[]` rather than throwing, because a malformed tag list is not worth
 * failing a Content write over.
 *
 * Dedupe keeps the FIRST spelling of each case-insensitive key, so typing
 * "Promo" after "promo" keeps "promo" and does not add a second badge that
 * reads the same. Order is preserved (the operator's order, not alphabetical):
 * the picker shows them in the order they were added, and re-sorting would
 * shuffle badges under the cursor every time one is removed.
 */
export function normalizeTags(input: unknown): string[] {
  let raw: unknown[] = []
  if (Array.isArray(input)) {
    raw = input
  } else if (typeof input === 'string') {
    const trimmed = input.trim()
    if (trimmed === '') return []
    try {
      const parsed: unknown = JSON.parse(trimmed)
      raw = Array.isArray(parsed) ? parsed : []
    } catch {
      // Not JSON. A single typed value is still a reasonable tag — accept it
      // rather than silently dropping what the operator wrote.
      raw = [trimmed]
    }
  }

  const seen = new Set<string>()
  const out: string[] = []
  for (const value of raw) {
    const tag = toTag(value)
    if (tag === null) continue
    const key = tagKey(tag)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(tag)
    if (out.length >= TAG_MAX_COUNT) break
  }
  return out
}

/**
 * Every tag in use, deduped case-insensitively, alphabetically sorted — the
 * picker's suggestion list.
 *
 * Case-insensitive dedupe keeps the FIRST spelling encountered, which depends
 * on iteration order; callers pass the library newest-first, so the most
 * recently used spelling wins. That is the behaviour a reader expects: a tag
 * they just retyped differently shows up as they last wrote it.
 */
export function mergeTagSuggestions(items: Array<{ tags?: string[] }>): string[] {
  const byKey = new Map<string, string>()
  for (const item of items) {
    for (const tag of item.tags ?? []) {
      const clean = toTag(tag)
      if (clean === null) continue
      const key = tagKey(clean)
      if (!byKey.has(key)) byKey.set(key, clean)
    }
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b))
}

/**
 * Whether two tag lists hold the same labels, ignoring order.
 *
 * Used by the Edit panel to decide if the PATCH should carry `tags` at all —
 * the same "only send what changed" rule `creationMethod` follows, so opening
 * a row and saving without touching the field leaves the stored value alone.
 */
export function tagsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const keys = new Set(a.map(tagKey))
  return b.every((tag) => keys.has(tagKey(tag)))
}
