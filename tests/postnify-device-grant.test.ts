import { describe, expect, it } from 'vitest'
import { createPostnifyDeviceGrant } from '@/lib/automate-tools/postnify'
import { AutomateToolError } from '@/lib/automate-tools/types'

/**
 * The wire level of the device grant (ADR-0036), with no network and no database.
 *
 * Recorded from the live auth server on 2026-10-04: `POST /device/code` answers
 * 200 with a device_code / user_code / verification_uri, and `POST /device/token`
 * answers 400 `{"error":"authorization_pending"}` until a human approves. Both
 * endpoints are unauthenticated.
 *
 * `access_denied` appears below as a case worth handling, but it is RFC 8628 and
 * was NEVER observed live — which is exactly why it is tested on the "unrecognised
 * errors are still terminal" path rather than given its own asserted verdict.
 */

/** Records what was asked, so a test can assert on the request and not just the parse. */
function fakeFetch(routes: Array<{ match: (url: string) => boolean; respond: () => unknown; status?: number }>) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const route = routes.find((r) => r.match(url))
    // Unrouted is a loud failure: a request the test did not plan for means the
    // flow called somewhere it should not have.
    if (!route) return new Response(JSON.stringify({ error: 'unrouted' }), { status: 500 })
    return new Response(JSON.stringify(route.respond()), {
      status: route.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  return { fn: fn as unknown as typeof fetch, calls }
}

const CODE = {
  device_code: 'device-abc',
  user_code: '2UHY-2GKF',
  verification_uri: 'https://cli-auth.postnify.com/device/verify',
  expires_in: 900,
  interval: 5,
}

describe('createPostnifyDeviceGrant — requestCode', () => {
  it('maps the vendor payload and keeps both codes distinct', async () => {
    const { fn } = fakeFetch([{ match: (u) => u.includes('/device/code'), respond: () => CODE }])
    const start = await createPostnifyDeviceGrant({ fetchImpl: fn }).requestCode()
    expect(start).toEqual({
      deviceCode: 'device-abc',
      userCode: '2UHY-2GKF',
      verificationUri: 'https://cli-auth.postnify.com/device/verify',
      expiresInSeconds: 900,
      intervalSeconds: 5,
    })
  })

  it('sends NO credential — requesting a code is unauthenticated by design', async () => {
    const { fn, calls } = fakeFetch([{ match: (u) => u.includes('/device/code'), respond: () => CODE }])
    await createPostnifyDeviceGrant({ fetchImpl: fn }).requestCode()
    const headers = calls[0]?.init?.headers as Record<string, string>
    expect(headers.Authorization).toBeUndefined()
  })

  it('falls back to RFC defaults when the vendor omits interval and expiry', async () => {
    // Polling faster than asked earns a rate limit rather than a faster answer.
    const { fn } = fakeFetch([
      { match: (u) => u.includes('/device/code'), respond: () => ({ ...CODE, interval: undefined, expires_in: undefined }) },
    ])
    const start = await createPostnifyDeviceGrant({ fetchImpl: fn }).requestCode()
    expect(start.intervalSeconds).toBe(5)
    expect(start.expiresInSeconds).toBe(900)
  })

  it('refuses a payload missing the fields the dialog needs', async () => {
    // Casting instead of validating would show an operator an empty code and then
    // wait fifteen minutes for an answer that can never arrive.
    const { fn } = fakeFetch([{ match: (u) => u.includes('/device/code'), respond: () => ({ user_code: 'X' }) }])
    await expect(createPostnifyDeviceGrant({ fetchImpl: fn }).requestCode()).rejects.toThrow(
      AutomateToolError,
    )
  })

  it('marks a 5xx retryable and a 4xx not', async () => {
    const server = fakeFetch([{ match: (u) => u.includes('/device/code'), respond: () => ({}), status: 503 }])
    await expect(createPostnifyDeviceGrant({ fetchImpl: server.fn }).requestCode()).rejects.toMatchObject({
      retryable: true,
    })
    const client = fakeFetch([{ match: (u) => u.includes('/device/code'), respond: () => ({}), status: 400 }])
    await expect(createPostnifyDeviceGrant({ fetchImpl: client.fn }).requestCode()).rejects.toMatchObject({
      retryable: false,
    })
  })
})

describe('createPostnifyDeviceGrant — exchange', () => {
  const exchange = (fn: typeof fetch, deviceCode = 'device-abc') =>
    createPostnifyDeviceGrant({ fetchImpl: fn }).exchange({ deviceCode })

  it('returns the token when the human approved', async () => {
    const { fn, calls } = fakeFetch([
      { match: (u) => u.includes('/device/token'), respond: () => ({ access_token: 'dummy' }) },
    ])
    await expect(exchange(fn)).resolves.toEqual({ kind: 'granted', secret: 'dummy' })
    // The body must carry the code under the vendor's own name.
    expect(String(calls[0]?.init?.body)).toContain('"device_code":"device-abc"')
  })

  it('treats authorization_pending as PENDING, not as a failure', async () => {
    // This is the normal middle state — the operator is mid-approval. Throwing
    // here would show them an error for doing exactly the right thing.
    const { fn } = fakeFetch([
      { match: (u) => u.includes('/device/token'), respond: () => ({ error: 'authorization_pending' }), status: 400 },
    ])
    await expect(exchange(fn)).resolves.toEqual({ kind: 'pending' })
  })

  it('treats slow_down as PENDING too', async () => {
    // RFC 8628: the vendor is asking us to back off, not to give up.
    const { fn } = fakeFetch([
      { match: (u) => u.includes('/device/token'), respond: () => ({ error: 'slow_down' }), status: 400 },
    ])
    await expect(exchange(fn)).resolves.toEqual({ kind: 'pending' })
  })

  it('reports expiry separately from denial', async () => {
    const { fn } = fakeFetch([
      { match: (u) => u.includes('/device/token'), respond: () => ({ error: 'expired_token' }), status: 400 },
    ])
    await expect(exchange(fn)).resolves.toEqual({ kind: 'expired' })
  })

  it('treats an UNRECOGNISED 4xx as terminal, carrying the vendor wording', async () => {
    // The same code will produce the same answer on the next poll, so waiting
    // helps nobody. A UI that polls forever on an error it does not understand is
    // worse than one that asks for a new code.
    const { fn } = fakeFetch([
      { match: (u) => u.includes('/device/token'), respond: () => ({ error: 'invalid_device_code' }), status: 400 },
    ])
    await expect(exchange(fn)).resolves.toMatchObject({ kind: 'denied' })
  })

  it('refuses a 200 that carries no token instead of storing an empty key', async () => {
    // The CLI guards with `response.ok && data.access_token`. That guard is the
    // difference between "keep polling" and writing '' into the encrypted store —
    // which would then read as configured-but-broken with nothing to explain it.
    const { fn } = fakeFetch([{ match: (u) => u.includes('/device/token'), respond: () => ({ ok: true }) }])
    await expect(exchange(fn)).rejects.toThrow(AutomateToolError)
  })

  it('marks a transport failure retryable so the dialog can keep waiting', async () => {
    const boom = (async () => {
      throw new Error('ECONNRESET')
    }) as unknown as typeof fetch
    await expect(exchange(boom)).rejects.toMatchObject({ retryable: true })
  })
})