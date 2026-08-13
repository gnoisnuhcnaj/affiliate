import { timingSafeEqual } from 'node:crypto'

/**
 * Verify the agent API key from the Authorization: Bearer header.
 * Constant-time comparison to avoid timing attacks.
 */
export function verifyAgentAuth(request: Request): boolean {
  const expected = process.env.AGENT_API_KEY
  if (!expected) return false
  const header = request.headers.get('authorization') ?? ''
  if (!header.startsWith('Bearer ')) return false
  const token = header.slice('Bearer '.length)
  const a = Buffer.from(token)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
