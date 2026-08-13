import { describe, expect, it } from 'vitest'
import { verifyAgentAuth } from '@/lib/api-auth'

process.env.AGENT_API_KEY = 'test-secret-key'

const makeRequest = (authHeader?: string) =>
  new Request('http://localhost/api/agent/tasks', {
    headers: authHeader ? { authorization: authHeader } : {},
  })

describe('verifyAgentAuth', () => {
  it('accepts a valid bearer token', () => {
    expect(verifyAgentAuth(makeRequest('Bearer test-secret-key'))).toBe(true)
  })

  it('rejects a wrong token', () => {
    expect(verifyAgentAuth(makeRequest('Bearer wrong'))).toBe(false)
  })

  it('rejects missing header', () => {
    expect(verifyAgentAuth(makeRequest())).toBe(false)
  })

  it('rejects non-bearer scheme', () => {
    expect(verifyAgentAuth(makeRequest('Basic test-secret-key'))).toBe(false)
  })
})
