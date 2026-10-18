/** Match quoted credential literals, not type annotations or variable references. */
export function credentialLiterals(source: string): string[] {
  const matches: string[] = []
  const pattern = /\b(?:password|token|access_token|refresh_token)["']?\s*:\s*(["'])([^"'\r\n]{8,})\1/g
  for (const match of source.matchAll(pattern)) {
    const value = match[2]
    // Deliberately named test fixtures/placeholders, never real credentials.
    if (/^(?:synthetic(?:[-_]|$)|change-me(?:[-_]|$)|your[-_]|<[^>]+>$|\$\{[^}]+\}$)/i.test(value)) continue
    matches.push(match[0])
  }
  return matches
}
