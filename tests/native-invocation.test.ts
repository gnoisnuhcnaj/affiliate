import { expect, it } from 'vitest'
import { nativeInvocationId } from '@/lib/agent-mcp/native-invocation'

const binding = { workspaceId: 'workspace-a', identityId: 'human-a', delegationId: 'grant-a', connectorSessionId: 'connector-a', clientSessionId: 'server-issued-client-session' }
it('reuses a durable operation identity for an exact invocation after response loss', () => {
  expect(nativeInvocationId(binding, 10)).toBe(nativeInvocationId({ ...binding }, 10))
  expect(nativeInvocationId(binding, 10)).toMatch(/^native_[a-f0-9]{64}$/)
})
it('separates typed request IDs and authenticated client, user, grant and connector sessions', () => {
  const first = nativeInvocationId(binding, 10)
  expect(nativeInvocationId(binding, '10')).not.toBe(first)
  for (const key of Object.keys(binding) as Array<keyof typeof binding>) {
    expect(nativeInvocationId({ ...binding, [key]: 'different' }, 10)).not.toBe(first)
  }
  expect(nativeInvocationId(binding, 11)).not.toBe(first)
})
it('rejects malformed IDs and missing server-issued bindings instead of generating random fallback IDs', () => {
  for (const id of [NaN, Infinity, 1.1, Number.MAX_SAFE_INTEGER + 1, '']) expect(() => nativeInvocationId(binding, id)).toThrow()
  expect(() => nativeInvocationId({ ...binding, clientSessionId: '' }, 1)).toThrow()
})
