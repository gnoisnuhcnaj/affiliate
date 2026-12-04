import { expect, it } from 'vitest'
import { agentConsentCallback } from '@/lib/agent-auth/callback'
it('preserves state and emits exactly one authorization response on registered callback', () => {
  const url = new URL(agentConsentCallback({ decision: 'approved', redirectUri: 'http://127.0.0.1:54321/callback', state: 'synthetic state/&', code: `ac1_${'a'.repeat(43)}` }))
  expect(url.searchParams.get('state')).toBe('synthetic state/&')
  expect(url.searchParams.get('code')).toBe(`ac1_${'a'.repeat(43)}`)
  expect(url.hash).toBe('')
  const denied = new URL(agentConsentCallback({ decision: 'denied', redirectUri: 'https://client.test/callback', state: 'synthetic', error: 'access_denied' }))
  expect(denied.searchParams.get('error')).toBe('access_denied')
  expect(denied.searchParams.has('code')).toBe(false)
})
it('rejects callback response injection or credential-bearing locations', () => {
  for (const redirectUri of ['https://client.test/callback?code=other', 'https://client.test/callback?state=other', 'javascript:alert(1)', 'https://user:secret@client.test/callback']) expect(() => agentConsentCallback({ decision: 'denied', redirectUri, state: 'synthetic', error: 'access_denied' })).toThrow()
})
