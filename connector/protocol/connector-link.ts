import { z } from 'zod'

/**
 * Connecting a PC without a file or a typed code (ADR-0100).
 *
 * The app picks its own connection ID and one-use pairing code, and opens the browser with only
 * the ID and the SHA-256 of that code. A signed-in person approves it there; the app then redeems
 * the code it never showed to anyone.
 */

export const CONNECT_PC_PATH = '/connect-pc'

export const connectorLinkSchema = z.strictObject({
  bridgeId: z.string().regex(/^[A-Za-z0-9_-]{21}$/),
  /** SHA-256 of the pairing code, exactly as the server stores it. */
  proof: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().trim().min(1).max(100),
})

export type ConnectorLink = z.infer<typeof connectorLinkSchema>

/** Six digits shown by the app and the website, so nobody approves someone else's PC. */
export function linkConfirmation(proof: string): string {
  const digits = String(Number.parseInt(proof.slice(0, 12), 16) % 1_000_000).padStart(6, '0')
  return `${digits.slice(0, 3)} ${digits.slice(3)}`
}

export function buildConnectPcUrl(origin: string, link: ConnectorLink): string {
  const url = new URL(CONNECT_PC_PATH, origin)
  url.searchParams.set('id', link.bridgeId)
  url.searchParams.set('proof', link.proof)
  url.searchParams.set('pc', link.name)
  return url.toString()
}

export function readConnectPcParams(params: Record<string, string | string[] | undefined>): ConnectorLink | null {
  const parsed = connectorLinkSchema.safeParse({ bridgeId: params.id, proof: params.proof, name: params.pc })
  return parsed.success ? parsed.data : null
}
