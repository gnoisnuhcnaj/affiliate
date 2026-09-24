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

/**
 * Why a link cannot be recorded, or null when it is acceptable.
 *
 * https-only is not politeness: a `javascript:` or `data:` URL in a field
 * later rendered as a link would be an injection vector.
 */
export function requireHttps(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return 'Link wajib diisi'
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return 'Link tidak valid'
  }
  if (parsed.protocol !== 'https:') return 'Link harus berupa https'
  return null
}
