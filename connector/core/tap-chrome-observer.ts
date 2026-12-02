import { z } from 'zod'
import { createTapFixtureIdentityCheck } from './tap-fixture-identity'

const targets = z.array(z.object({ type: z.string(), url: z.string().max(4096), webSocketDebuggerUrl: z.string().max(1024).optional() })).max(64)
const reply = z.object({ id: z.literal(1), result: z.object({ result: z.object({ value: z.object({ url: z.string().max(4096), visible: z.literal(true), focused: z.literal(true) }) }) }) })

async function readTargets(response: Response) {
  if (!response.ok || !response.body) throw new Error('Chrome target discovery unavailable')
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      if ((bytes += part.value.byteLength) > 64 * 1024) throw new Error('Chrome target list too large')
      parts.push(part.value)
    }
    return targets.parse(JSON.parse(Buffer.concat(parts).toString('utf8')))
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}

function readDocument(endpoint: string, expectedUrl: string, signal: AbortSignal, connect: (url: string) => WebSocket) {
  signal.throwIfAborted()
  return new Promise<string>((resolve, reject) => {
    const socket = connect(endpoint)
    let settled = false
    const done = (url?: string) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', abort)
      socket.close()
      if (url) resolve(url)
      else reject(new Error('Chrome active document could not be verified'))
    }
    const abort = () => done()
    signal.addEventListener('abort', abort, { once: true })
    socket.addEventListener('error', abort, { once: true })
    socket.addEventListener('close', abort, { once: true })
    socket.addEventListener('open', () => {
      try {
        signal.throwIfAborted()
        socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
          // Fixed read-only expression; never evaluate job or page-provided code.
          expression: '({url: location.href, visible: document.visibilityState === "visible", focused: document.hasFocus()})', returnByValue: true,
        } }))
      } catch { done() }
    }, { once: true })
    socket.addEventListener('message', event => {
      try {
        if (typeof event.data !== 'string' || event.data.length > 8192) return done()
        const data = JSON.parse(event.data)
        if (data.id !== 1) return
        const parsed = reply.safeParse(data)
        const url = parsed.success ? parsed.data.result.result.value.url : undefined
        done(url === expectedUrl ? url : undefined)
      } catch { done() }
    })
  })
}

/** Caller owns a dedicated loopback forward bound to the selected Android and its cleanup. */
export function createTapChromeObserver(options: {
  selectedSerial: string
  expectedUrl: string
  debugPort: number
  foregroundPackage: (serial: string, signal: AbortSignal) => Promise<string>
  fetch?: typeof fetch
  connect?: (url: string) => WebSocket
}) {
  const { selectedSerial, expectedUrl, debugPort, foregroundPackage } = options
  if (!Number.isInteger(debugPort) || debugPort < 1024 || debugPort > 65535) throw new Error('Invalid local Chrome debug port')
  const host = `127.0.0.1:${debugPort}`
  const fetchTargets = options.fetch ?? fetch
  const connect = options.connect ?? (url => new WebSocket(url))
  return createTapFixtureIdentityCheck({ selectedSerial, expectedUrl, observe: async (serial, outerSignal) => {
    const signal = AbortSignal.any([outerSignal, AbortSignal.timeout(3000)])
    if (await foregroundPackage(serial, signal) !== 'com.android.chrome') throw new Error('Chrome is not in the foreground')
    signal.throwIfAborted()
    const pages = (await readTargets(await fetchTargets(`http://${host}/json/list`, { signal, redirect: 'error', cache: 'no-store' }))).filter(target => target.type === 'page')
    if (pages.length !== 1 || pages[0].url !== expectedUrl || !pages[0].webSocketDebuggerUrl) throw new Error('Expected exactly one Chrome fixture tab')
    const endpoint = new URL(pages[0].webSocketDebuggerUrl)
    if (endpoint.protocol !== 'ws:' || endpoint.host !== host || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
        !/^\/devtools\/page\/[A-Za-z0-9_-]{1,128}$/.test(endpoint.pathname)) throw new Error('Unexpected Chrome debugger endpoint')
    const activeDocumentUrl = await readDocument(endpoint.href, expectedUrl, signal, connect)
    return { foregroundPackage: await foregroundPackage(serial, signal), activeDocumentUrl, visibleDocumentCount: 1 }
  } })
}
