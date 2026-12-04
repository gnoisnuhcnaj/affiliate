import { createHash } from 'node:crypto'
import { ToolSchema, CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const nativeSessionSchema = z.strictObject({
  workspaceId: id, bridgeId: id, generation: z.number().int().positive(), sessionId: id,
  catalogDigest: digest, expiresAt: z.iso.datetime(),
})
export type NativeMobileSession = z.infer<typeof nativeSessionSchema>
export type NativeConnectorBinding = Pick<NativeMobileSession, 'workspaceId' | 'bridgeId' | 'generation'>
export function nativeSessionOwnedBy(session: NativeMobileSession, binding: NativeConnectorBinding): boolean {
  return session.workspaceId === binding.workspaceId && session.bridgeId === binding.bridgeId && session.generation === binding.generation
}
export const nativeCatalogSchema = z.array(ToolSchema).min(1).max(512)
export const nativeCommandSchema = z.strictObject({ name: z.string().min(1).max(200), arguments: z.record(z.string(), z.unknown()) })
export const nativeClaimSchema = z.strictObject({
  session: nativeSessionSchema, jobId: id, claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expiresAt: z.iso.datetime(), digest, command: nativeCommandSchema,
})
export type NativeMobileClaim = z.infer<typeof nativeClaimSchema>
export const nativeProofSchema = nativeClaimSchema.omit({ command: true })
export type NativeMobileProof = z.infer<typeof nativeProofSchema>
export const nativeBridgeRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('catalog'), tools: nativeCatalogSchema, catalogDigest: digest }),
  z.strictObject({ action: z.literal('poll'), session: nativeSessionSchema }),
  z.strictObject({ action: z.literal('checkpoint'), proof: nativeProofSchema }),
  z.strictObject({ action: z.literal('complete'), proof: nativeProofSchema, result: CallToolResultSchema }),
])

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const json = JSON.stringify(value)
    if (json === undefined || typeof value === 'number' && !Number.isFinite(value)) throw new Error('Expected JSON-native value')
    return json
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('Expected plain JSON object')
  return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`
}
export function nativeValueDigest(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex')
}
export function nativeCatalogDigest(input: unknown): string {
  const tools = nativeCatalogSchema.parse(input)
  if (new Set(tools.map(tool => tool.name)).size !== tools.length) throw new Error('Duplicate native tool names')
  return nativeValueDigest([...tools].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}
export function assertNativeSession(actual: NativeMobileSession, expected: NativeMobileSession, now = Date.now()): void {
  if (nativeValueDigest(actual) !== nativeValueDigest(expected) || !(Date.parse(actual.expiresAt) > now)) throw new Error('Native connector session changed or expired')
}
export function nativeClaimProof(claim: NativeMobileClaim): NativeMobileProof {
  return nativeProofSchema.parse({ session: claim.session, jobId: claim.jobId, claimToken: claim.claimToken, expiresAt: claim.expiresAt, digest: claim.digest })
}
