import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A source-read guard on the badge's status maps.
 *
 * The badge falls back with `LABELS[status] ?? LABELS.unknown`, which is the right
 * default for `broken` — an unrecognised status there should not look like a
 * failure. But that same fallback is actively MISLEADING for a status that means
 * something is wrong: a fourth status added to the derivation without a matching
 * label here would render as "Not Connected", i.e. as "no problem", on exactly the
 * rows that need attention.
 *
 * So the invariant is pinned: every value the derivation can produce has a label
 * and a variant. Reading the source is crude but it is the only way to check a
 * `Record` literal without exporting it just for a test.
 */

const SOURCE = readFileSync(
  path.join(process.cwd(), 'components/account-automate-tool-badge.tsx'),
  'utf-8',
)

/** Mirrors `ConnectionStatus` in lib/account-connection.ts (ADR-0037). */
const STATUSES = ['unknown', 'connected', 'broken', 'mismatch'] as const

function mapFor(name: 'LABELS' | 'VARIANTS'): string {
  const match = SOURCE.match(new RegExp(`const ${name}[^=]*= \\{([^}]*)\\}`))
  if (!match?.[1]) throw new Error(`${name} not found in the badge source`)
  return match[1]
}

describe('AccountAutomateToolBadge status maps', () => {
  it.each(STATUSES)('has a label for "%s"', (status) => {
    expect(mapFor('LABELS')).toContain(`${status}:`)
  })

  it.each(STATUSES)('has a variant for "%s"', (status) => {
    expect(mapFor('VARIANTS')).toContain(`${status}:`)
  })

  it('never renders a mismatched mapping as harmless', () => {
    // The specific hazard: 'mismatch' must not fall through to the outline
    // 'unknown' variant, which reads as "not a problem".
    expect(mapFor('VARIANTS')).toMatch(/mismatch:\s*'destructive-light'/)
    expect(mapFor('LABELS')).toMatch(/mismatch:\s*'Wrong Account'/)
  })
})