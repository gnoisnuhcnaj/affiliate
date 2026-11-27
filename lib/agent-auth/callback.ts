import 'server-only'
import { validateAgentRedirect } from './contract'
/** Build only from a consumed consent result, never from arbitrary query parameters. */
export function agentConsentCallback(result: { redirectUri: string; state: string; decision: 'approved'; code: string } | { redirectUri: string; state: string; decision: 'denied'; error: string }) {
  validateAgentRedirect(result.redirectUri, [result.redirectUri])
  const url = new URL(result.redirectUri)
  if (['code', 'state', 'error', 'error_description'].some(key => url.searchParams.has(key))) throw new Error('OAuth response parameters already present in callback')
  url.searchParams.set('state', result.state)
  if (result.decision === 'approved') {
    if (!/^ac1_[A-Za-z0-9_-]{43}$/.test(result.code)) throw new Error('Invalid authorization response')
    url.searchParams.set('code', result.code)
  } else url.searchParams.set('error', 'access_denied')
  return url.toString()
}
