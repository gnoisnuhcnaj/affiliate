import 'server-only'

/** Browser mutations must originate at this application, not a sibling domain. */
export function sameOriginMutation(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin || origin === 'null') return false
  const configuredOrigin = process.env.AUTH_APP_ORIGIN?.trim()
  if (!configuredOrigin) return origin === new URL(request.url).origin
  try {
    // TLS may terminate at Openship: request.url can describe the internal hop.
    // Trust only server configuration, never arbitrary X-Forwarded-* headers.
    const canonical = new URL(configuredOrigin)
    if (!['https:', 'http:'].includes(canonical.protocol) || canonical.username || canonical.password ||
      canonical.pathname !== '/' || canonical.search || canonical.hash) return false
    return origin === canonical.origin
  } catch { return false }
}

/** Enforce the actual streamed byte count, not only a forgeable Content-Length. */
export async function readAuthJson(request: Request, maxBytes = 8192): Promise<unknown> {
  if (!request.body) return null
  const reader = request.body.getReader()
  let expired = false
  const cancel = () => { void reader.cancel().catch(() => {}) }
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => { expired = true; cancel(); resolve(null) }, 10_000)
  })
  const parse = async (): Promise<unknown> => {
    let length = 0
    const chunks: Uint8Array[] = []
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (expired) return null
        if (done) break
        length += value.byteLength
        if (length > maxBytes) { cancel(); return null }
        chunks.push(value)
      }
      const bytes = new Uint8Array(length)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
      return JSON.parse(new TextDecoder().decode(bytes)) as unknown
    } catch { return null }
    finally { reader.releaseLock() }
  }
  try { return await Promise.race([parse(), deadline]) }
  finally { clearTimeout(timer) }
}

export function safeLoginRedirect(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000- \u007f]/.test(value)) return '/'
  try {
    const origin = 'https://redirect.invalid'
    const target = new URL(value, origin)
    return target.origin === origin ? `${target.pathname}${target.search}${target.hash}` : '/'
  } catch { return '/' }
}
