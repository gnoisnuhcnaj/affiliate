import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { pollDeviceConnect, startDeviceConnect } from '@/lib/api-automate-tools'
import { activityLog, appSettings } from '@/db/schema'
import { engineCredentialKey } from '@/lib/automate-tools/credentials'
import { PROVIDERS } from '@/lib/automate-tools/registry'
import { AutomateToolError, type AutomateToolDeviceGrant, type DeviceGrantOutcome } from '@/lib/automate-tools/types'

/**
 * The connect flow against a real database (ADR-0036).
 *
 * What matters here is what gets STORED. The grant returns a token the app has
 * never seen, and the two ways that can go wrong — writing it in the clear, or
 * writing something empty — both produce a key store that looks configured and
 * fails later with nothing in the log to explain it. So these assertions read the
 * raw row rather than trusting the resolver.
 */

type Db = Awaited<ReturnType<typeof createTestDb>>

const PROVIDER = 'postnify'
const SECRET = 'pos_minted_by_device_flow'

beforeEach(() => {
  process.env.CREDENTIALS_SECRET = 'suite-secret'
})
afterEach(() => {
  delete process.env.CREDENTIALS_SECRET
})

/** Swap the grant through the registry the app actually reads — never vi.mock. */
function withGrant(grant: AutomateToolDeviceGrant): void {
  PROVIDERS[PROVIDER] = { ...PROVIDERS[PROVIDER], deviceGrant: grant }
}

function restoreProvider(): void {
  PROVIDERS[PROVIDER] = { ...PROVIDERS[PROVIDER], deviceGrant: undefined }
}

function grantReturning(outcome: DeviceGrantOutcome): AutomateToolDeviceGrant {
  return {
    requestCode: async () => ({
      deviceCode: 'device-abc',
      userCode: '2UHY-2GKF',
      verificationUri: 'https://cli-auth.postnify.com/device/verify',
      expiresInSeconds: 900,
      intervalSeconds: 5,
    }),
    exchange: async () => outcome,
  }
}

async function rawStored(db: Db, providerId: string): Promise<string | null> {
  const row = (await db.select().from(appSettings).where(eq(appSettings.key, engineCredentialKey(providerId))))[0]
  return row?.value ?? null
}

describe('startDeviceConnect', () => {
  it('hands back the code a human needs to approve', async () => {
    const db = await createTestDb()
    withGrant(grantReturning({ kind: 'pending' }))
    const result = await startDeviceConnect(db, PROVIDER)
    restoreProvider()
    expect(result).toMatchObject({ kind: 'ready' })
    expect(result.kind === 'ready' && result.start.userCode).toBe('2UHY-2GKF')
  })

  it('reports UNSUPPORTED for a tool that cannot be authorised in-app', async () => {
    // A provider with no deviceGrant keeps the paste-a-key path; saying so beats
    // letting an admin press a button that is guaranteed to 404.
    const db = await createTestDb()
    restoreProvider()
    expect(await startDeviceConnect(db, PROVIDER)).toMatchObject({ kind: 'unsupported' })
  })

  it('reports an unknown provider distinctly from an unsupported one', async () => {
    const db = await createTestDb()
    expect(await startDeviceConnect(db, 'tidak-ada')).toMatchObject({ kind: 'unknown_provider' })
  })

  it('refuses to start without CREDENTIALS_SECRET', async () => {
    // Asking a human to approve a tool whose credential we could not store would
    // burn their approval for nothing.
    const db = await createTestDb()
    delete process.env.CREDENTIALS_SECRET
    withGrant(grantReturning({ kind: 'pending' }))
    const result = await startDeviceConnect(db, PROVIDER)
    restoreProvider()
    expect(result).toMatchObject({ kind: 'credentials_unavailable' })
  })
})

describe('pollDeviceConnect', () => {
  it('stores the granted token ENCRYPTED and logs the event without the value', async () => {
    const db = await createTestDb()
    withGrant(grantReturning({ kind: 'granted', secret: SECRET }))
    const result = await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
    restoreProvider()

    expect(result).toEqual({ kind: 'granted', providerId: PROVIDER })

    const stored = await rawStored(db, PROVIDER)
    expect(stored).toBeTruthy()
    // The 'v1:iv:tag:ciphertext' envelope is the proof it was encrypted, and the
    // absence of the token is the proof the raw value never landed.
    expect(stored?.startsWith('v1:')).toBe(true)
    expect(stored).not.toContain(SECRET)

    const rows = await db.select().from(activityLog).where(eq(activityLog.event, 'engine_api_key_connected'))
    expect(rows).toHaveLength(1)
    // The event, never the value — the rule the paste-a-key path already follows.
    expect(String(rows[0]?.detail)).toContain(PROVIDER)
    expect(String(rows[0]?.detail)).not.toContain(SECRET)
  })

  it('writes NOTHING while the human is still approving', async () => {
    const db = await createTestDb()
    withGrant(grantReturning({ kind: 'pending' }))
    const result = await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
    restoreProvider()
    expect(result).toEqual({ kind: 'pending', providerId: PROVIDER })
    expect(await rawStored(db, PROVIDER)).toBeNull()
  })

  it('writes NOTHING for a terminal outcome', async () => {
    // An expired or denied code leaves no half-finished credential behind.
    const db = await createTestDb()
    for (const outcome of [{ kind: 'expired' } as const, { kind: 'denied', error: 'access_denied' } as const]) {
      withGrant(grantReturning(outcome))
      const result = await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
      expect(result.kind).toBe(outcome.kind)
      expect(await rawStored(db, PROVIDER)).toBeNull()
    }
    restoreProvider()
  })

  it('is harmless to poll again after a grant — a spent code is denied, and the key stays', async () => {
    // What makes a double click safe: the vendor rejects the spent code, and the
    // credential that was already stored is left exactly as it was.
    const db = await createTestDb()
    withGrant(grantReturning({ kind: 'granted', secret: SECRET }))
    await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
    const afterGrant = await rawStored(db, PROVIDER)

    withGrant(grantReturning({ kind: 'denied', error: 'invalid_device_code' }))
    const second = await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
    restoreProvider()

    expect(second).toMatchObject({ kind: 'denied' })
    expect(await rawStored(db, PROVIDER)).toBe(afterGrant)
  })

  it('refuses to poll without CREDENTIALS_SECRET and stores nothing', async () => {
    const db = await createTestDb()
    delete process.env.CREDENTIALS_SECRET
    withGrant(grantReturning({ kind: 'granted', secret: SECRET }))
    const result = await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
    restoreProvider()
    expect(result).toMatchObject({ kind: 'credentials_unavailable' })
    expect(await rawStored(db, PROVIDER)).toBeNull()
  })

  it('surfaces a transport failure as retryable rather than as a verdict', async () => {
    // The dialog decides between "poll again" and "start a new code" from this,
    // so a network blip must not be mistaken for a rejection.
    const db = await createTestDb()
    withGrant({
      requestCode: async () => {
        throw new Error('unused')
      },
      exchange: async () => {
        throw new AutomateToolError('Postnify tidak dapat dihubungi: ECONNRESET', true, PROVIDER)
      },
    })
    const result = await pollDeviceConnect(db, PROVIDER, 'device-abc', 'admin')
    restoreProvider()
    expect(result).toMatchObject({ kind: 'engine_error', retryable: true })
  })
})