/**
 * Link rules shared by the manual-posting form and the API that records it.
 *
 * A separate module, not a new export in `api-unggahan.ts` or
 * `publication-manual.ts`: both import Drizzle, and the form is a client
 * component. Putting a pure function in a file that drags the ORM into the
 * browser bundle would work but ship the database client to every visitor.
 *
 * The client runs these before submitting so a bad link explains itself under
 * the field instead of coming back as a toast. The server runs the same
 * function, so the two cannot drift — the client's inline error and the
 * server's rejection are literally the same rule.
 */

/** Schemes a pasted link may use. `http` is here on purpose (2026-09-24). */
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

/**
 * Why a link cannot be recorded, or null when it is acceptable.
 *
 * The scheme is OPTIONAL (2026-09-24). Staff type and paste `shopee.co.id/x`
 * far more often than the full `https://…`, and making them add it served
 * nothing — so a bare host is read as `https://` + that host, exactly what
 * `normalizePostUrl` in lib/api-unggahan.ts already did for stored uploads.
 * Both sides must agree on what gets stored, and this is that shape.
 *
 * What is still refused is any scheme that would EXECUTE on click:
 * `javascript:alert(1)` and `data:text/html,…` in a field later rendered as
 * an anchor are a stored-XSS vector. So the scheme, when one IS written, goes
 * through an allowlist — it is not "any URL parses".
 *
 * `javascript:alert(1)` therefore still fails: the retry below only fires for
 * input with no scheme at all, detected by `new URL` throwing on a bare host,
 * never for input that parses with a protocol.
 */
export function requireSafeLink(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return 'Link wajib diisi'

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    // No scheme — the shape staff actually type. Retry as https, the same
    // fallback normalizePostUrl uses.
    try {
      parsed = new URL(`https://${trimmed}`)
    } catch {
      return 'Link tidak valid'
    }
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return 'Link harus diawali http:// atau https://'
  // A scheme with no host names nothing: `http://` parses with an empty host,
  // and `http:///x` collapses to the host `x`.
  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return 'Link tidak valid'
  }
  return null
}

/**
 * Readable markers per platform, matched as a plain substring.
 *
 * NOT a host allowlist, on request 2026-09-24: staff paste whatever the share
 * sheet produced, and Shopee appears as `.co.id`, `.com`, a country domain
 * (`shopee.com.br`), a Tokopedia storefront selling the same programme, or its
 * own shortener. A host list rejects the valid ones and keeps chasing new
 * variants forever; the only thing this check is really for is catching a link
 * pasted into the wrong field.
 *
 * `shp.ee` is Shopee's shortener and carries no readable "shopee", so it is
 * listed separately — the same treatment `lib/products.ts` gives it.
 * `tokopedia` is Shopee-on-Tokopedia, agreed 2026-08-31.
 */
const PLATFORM_MARKERS: Record<string, readonly string[]> = {
  shopee: ['shopee', 'shp.ee', 'tokopedia'],
  threads: ['threads'],
  facebook: ['facebook', 'fb.watch', 'fb.com'],
  instagram: ['instagram'],
  tiktok: ['tiktok', 'tiktokv'],
}

/**
 * The platform a link plainly belongs to, or null when it names none.
 *
 * The HOST decides when it says anything. A path that merely mentions a
 * platform is not evidence of where the link goes: `facebook.com/shopee` is
 * a Facebook post about Shopee, and reading "shopee" out of its path would
 * let it through a Shopee field. The hostname is what the browser will
 * actually visit.
 *
 * The whole string is only consulted as a fallback, for the redirect shape
 * where the real destination is only in the query (`some-redirect.com/?url=
 * shopee.co.id`). There the host is a redirector, not the destination.
 *
 * Null is the common case and must stay permissive: an unrecognized host
 * (bit.ly, a shortener of unknown origin) says nothing about which platform
 * it belongs to, and refusing it would reject links that are fine. The
 * caller treats null as "no claim either way" and lets the row's own
 * platform stand.
 */
export function detectPlatformByMarker(url: string): string | null {
  const normalized = url.trim().toLowerCase()
  if (!normalized) return null

  const match = (haystack: string) => {
    for (const [platform, markers] of Object.entries(PLATFORM_MARKERS)) {
      if (markers.some((marker) => haystack.includes(marker))) return platform
    }
    return null
  }

  let host: string | null = null
  try {
    host = new URL(normalized).hostname.toLowerCase()
  } catch {
    // A bare host has no scheme; retry the way requireSafeLink does, so the
    // HOST rule applies to `facebook.com/shopee` whether or not the operator
    // typed `https://` in front of it.
    try {
      host = new URL(`https://${normalized}`).hostname.toLowerCase()
    } catch {
      host = null
    }
  }

  return (host && match(host)) || match(normalized)
}
