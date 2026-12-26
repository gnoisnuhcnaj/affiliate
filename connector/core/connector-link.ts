import { createHash, randomBytes } from 'node:crypto'
import { buildConnectPcUrl, linkConfirmation } from '../protocol/connector-link'
import { delay } from './mobile-platform-uploader'

/** A fresh link request. `code` stays inside this process; only its hash leaves the PC. */
export function createConnectorLink(origin: string, computerName: string) {
  // 16 random bytes are 22 base64url characters; connection IDs use 21 of the same alphabet.
  const bridgeId = randomBytes(16).toString('base64url').slice(0, 21)
  const code = `wpair_${randomBytes(24).toString('base64url')}`
  const proof = createHash('sha256').update(code).digest('hex')
  const name = computerName.trim().slice(0, 100) || 'PC Windows'
  return {
    bridgeId,
    code,
    url: buildConnectPcUrl(origin, { bridgeId, proof, name }),
    confirmation: linkConfirmation(proof),
  }
}

/** Asks until someone approved the request in the browser, or time runs out. */
export async function waitForApproval<T>(options: {
  redeem: () => Promise<T>
  signal: AbortSignal
  intervalMs?: number
  timeoutMs?: number
}): Promise<T> {
  const deadline = Date.now() + (options.timeoutMs ?? 15 * 60_000)
  for (;;) {
    options.signal.throwIfAborted()
    try {
      return await options.redeem()
    } catch (error) {
      // "Not approved yet" and a short network hiccup look the same from here; both just wait.
      if (Date.now() >= deadline) throw new Error('Belum disetujui di website', { cause: error })
    }
    await delay(options.intervalMs ?? 3000, options.signal)
  }
}
