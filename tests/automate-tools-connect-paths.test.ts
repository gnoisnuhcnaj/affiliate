import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUTOMATE_TOOLS_API, AUTOMATE_TOOLS_CONNECT_API, AUTOMATE_TOOLS_CONNECT_POLL_API } from '@/lib/api-paths'

/**
 * The composed connect URL must match a real route file.
 *
 * This bug already happened once: the client called `/connect/postnify` while the
 * route lived at `/[providerId]/connect`, and every attempt failed with a 404 the
 * dialog then misreported as a network problem. The repo has already paid for
 * this class of bug twice (photos→contents, three runtime bugs), and the file
 * these constants live in says so outright — which is exactly why the check is
 * mechanical rather than a reviewer's job.
 *
 * The rule: for every composed URL here, a `route.ts` must exist at the path the
 * URL resolves to.
 */

const ROUTE_ROOT = path.join(process.cwd(), 'app', 'api')

/**
 * Does a route exist for this URL?
 *
 * A concrete provider id in the URL (`postnify`) corresponds to a DYNAMIC segment
 * on disk (`[providerId]`), so the URL is walked segment by segment and a bracket
 * directory at that level satisfies the segment whatever it is named — which is
 * exactly the substitution Next performs at runtime. Anything with no matching
 * directory is a 404 waiting to happen.
 */
function routeExistsFor(urlPath: string): boolean {
  // ROUTE_ROOT is `app/api`, so the leading `/api` must come off — otherwise the
  // walk starts at `app/api/api` and finds nothing, which reads as "no route"
  // for every URL rather than as the bug it is.
  const withoutLeadingApi = urlPath.replace(/^\/api(?=\/|$)/, '').replace(/^\//, '')
  const segments = withoutLeadingApi.split('/').filter(Boolean)
  let dir = ROUTE_ROOT
  for (const [index, segment] of segments.entries()) {
    const isLast = index === segments.length - 1
    const concrete = path.join(dir, segment)
    const dynamic = readdirSync(dir).find((entry) => entry.startsWith('[') && entry.endsWith(']'))
    if (isLast) {
      // Only the final segment may satisfy the URL. An earlier directory that
      // happens to contain its own route.ts is a different, shorter route
      // (`/api/automate-tools` has one), not this one.
      if (existsSync(concrete) && existsSync(path.join(concrete, 'route.ts'))) return true
      return dynamic !== undefined && existsSync(path.join(dir, dynamic, 'route.ts'))
    }
    if (existsSync(concrete)) {
      dir = concrete
      continue
    }
    if (dynamic !== undefined) {
      dir = path.join(dir, dynamic)
      continue
    }
    return false
  }
  return existsSync(path.join(dir, 'route.ts'))
}

/** The two URLs the connect dialog actually issues, built exactly as it builds them. */
const START_URL = `${AUTOMATE_TOOLS_API}/postnify/${AUTOMATE_TOOLS_CONNECT_API}`
const POLL_URL = `${AUTOMATE_TOOLS_API}/postnify/${AUTOMATE_TOOLS_CONNECT_POLL_API}`

describe('Automate Tools connect routes', () => {
  it('composes the start URL to a route that exists', () => {
    expect(START_URL).toBe('/api/automate-tools/postnify/connect')
    expect(routeExistsFor(START_URL)).toBe(true)
  })

  it('composes the poll URL to a route that exists', () => {
    expect(POLL_URL).toBe('/api/automate-tools/postnify/connect/poll')
    expect(routeExistsFor(POLL_URL)).toBe(true)
  })

  it('rejects the reversed order, which is the bug that shipped', () => {
    // The failure mode this exists to catch: a dynamic segment sitting between
    // two constant halves. Reversing them still resolves to a string, still
    // typechecks, and still 404s only at runtime. The reversed form must fail the
    // same check, otherwise the test cannot tell a fix from a coincidence.
    const reversed = `${AUTOMATE_TOOLS_CONNECT_API}/postnify`
    expect(routeExistsFor(reversed)).toBe(false)
  })

  it('keeps the constants bare so they cannot be read as complete URLs', () => {
    // They are halves on purpose — a value starting with the base path would
    // invite `${CONSTANT}/${providerId}`, which is the bug above.
    expect(AUTOMATE_TOOLS_CONNECT_API.startsWith('/')).toBe(false)
    expect(AUTOMATE_TOOLS_CONNECT_POLL_API.startsWith('/')).toBe(false)
  })
})