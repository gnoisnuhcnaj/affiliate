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
 * `http` is accepted alongside `https` because operators paste what their
 * browser showed, and a Shopee share sometimes arrives as `http://` — making
 * them retype the scheme helped nobody.
 *
 * What is still refused is any scheme that would EXECUTE on click:
 * `javascript:alert(1)` and `data:text/html,…` in a field later rendered as
 * an anchor are a stored-XSS vector. So this is a scheme allowlist, not a
 * rule loosened to "any URL parses".
 *
 * A bare `shopee.co.id/produk` is NOT accepted — `new URL` reads that as a
 * relative path with no host, which would store a link that resolves against
 * our own domain. Prepending a scheme is the caller's job; the form's
 * placeholder and FieldError say so.
 */
export function requireSafeLink(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return 'Link wajib diisi'
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return 'Link tidak valid'
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return 'Link harus diawali http:// atau https://'
  // A scheme with no host is not a link to anything: `http:///x` parses.
  if (!parsed.hostname) return 'Link tidak valid'
  return null
}
