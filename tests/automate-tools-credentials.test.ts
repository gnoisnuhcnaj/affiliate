import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { appSettings } from '@/db/schema'
import {
  ENGINE_CREDENTIAL_PREFIX,
  clearEngineCredential,
  engineCredentialKey,
  getStoredEngineCredential,
  resolveEngineCredential,
  saveEngineCredential,
} from '@/lib/automate-tools/credentials'

type Db = Awaited<ReturnType<typeof createTestDb>>

/**
 * The point of this feature is that an admin can replace an expired key from
 * the app. These tests cover the two ways that can go wrong: a key written in
 * the clear, and a key that becomes unreadable after the fact and takes the
 * page down with it.
 */

const PROVIDER = 'postnify'
const LIVE_KEY = 'pos_live_key_do_not_log'

beforeEach(() => {
  process.env.CREDENTIALS_SECRET = 'suite-secret'
  process.env.POSTNIFY_API_KEY = 'pos_env_key'
})
afterEach(() => {
  delete process.env.CREDENTIALS_SECRET
  delete process.env.POSTNIFY_API_KEY
})

async function rawRow(db: Db, providerId: string): Promise<string | null> {
  const row = (await db.select().from(appSettings).where(eq(appSettings.key, engineCredentialKey(providerId))))[0]
  return row?.value ?? null
}

describe('engineCredentialKey', () => {
  it('namespaces per provider so it cannot collide with other settings', () => {
    // `caption_template` shares this table. A bare provider id would be one
    // careless rename away from overwriting it.
    expect(engineCredentialKey(PROVIDER)).toBe(`${ENGINE_CREDENTIAL_PREFIX}${PROVIDER}`)
    expect(engineCredentialKey('postnify')).not.toBe('caption_template')
    expect(engineCredentialKey('a')).not.toBe(engineCredentialKey('b'))
  })
})

describe('saveEngineCredential', () => {
  it('stores ciphertext, never the key itself', async () => {
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    const stored = await rawRow(db, PROVIDER)
    expect(stored).toBeTruthy()
    expect(stored).not.toContain(LIVE_KEY)
    // The versioned format lib/crypto.ts writes, so a future format change is
    // visible here rather than at decrypt time.
    expect(stored?.startsWith('v1:')).toBe(true)
  })

  it('round-trips through the resolver', async () => {
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.secret).toBe(LIVE_KEY)
    expect(resolved?.source).toBe('app')
  })

  it('overwrites rather than appending on a second write', async () => {
    // An expired key is REPLACED, not added alongside — two rows for one
    // provider would leave the answer up to read order.
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, 'pos_first')
    await saveEngineCredential(db, PROVIDER, 'pos_second')
    const rows = await db.select().from(appSettings).where(eq(appSettings.key, engineCredentialKey(PROVIDER)))
    expect(rows).toHaveLength(1)
    expect((await resolveEngineCredential(db, PROVIDER))?.secret).toBe('pos_second')
  })

  it('leaves other settings alone', async () => {
    // `caption_template` shares this table; a wrong key here would silently
    // break the agent's comment caption.
    const db = await createTestDb()
    // `caption_template` is already seeded by the migrations, so this asserts
    // on what is actually there rather than inserting a row that would collide.
    const before = (await db.select().from(appSettings).where(eq(appSettings.key, 'caption_template')))[0]
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    const after = (await db.select().from(appSettings).where(eq(appSettings.key, 'caption_template')))[0]
    expect(after?.value).toBe(before?.value)
  })

  it('throws rather than writing plaintext when CREDENTIALS_SECRET is absent', async () => {
    const db = await createTestDb()
    delete process.env.CREDENTIALS_SECRET
    await expect(saveEngineCredential(db, PROVIDER, LIVE_KEY)).rejects.toThrow()
    expect(await rawRow(db, PROVIDER)).toBeNull()
  })
})

describe('resolveEngineCredential', () => {
  it('prefers the stored key over the environment', async () => {
    // DB first is the whole feature: an admin saving a fresh key must win over
    // a stale value still sitting in .env.
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.secret).toBe(LIVE_KEY)
    expect(resolved?.source).toBe('app')
  })

  it('falls back to the environment when nothing is stored', async () => {
    // A deployment that has never opened the dialog must keep working.
    const db = await createTestDb()
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.secret).toBe('pos_env_key')
    expect(resolved?.source).toBe('env')
  })

  it('returns null when neither store has a key', async () => {
    const db = await createTestDb()
    delete process.env.POSTNIFY_API_KEY
    expect(await resolveEngineCredential(db, PROVIDER)).toBeNull()
  })

  it('falls back to the environment when CREDENTIALS_SECRET is missing', async () => {
    // Not a throw. This resolver runs during the render of /content, and a
    // missing crypto key must not 500 a page over a credential problem.
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    delete process.env.CREDENTIALS_SECRET
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.secret).toBe('pos_env_key')
    expect(resolved?.source).toBe('env')
  })

  it('falls back to the environment when the stored row cannot be decrypted', async () => {
    // The row exists but was written under a different CREDENTIALS_SECRET. An
    // unreadable key is not a reason to fail; the env value is a working one.
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    process.env.CREDENTIALS_SECRET = 'a-different-secret'
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.secret).toBe('pos_env_key')
    expect(resolved?.source).toBe('env')
  })

  it('returns null for a provider nobody registered', async () => {
    const db = await createTestDb()
    expect(await resolveEngineCredential(db, 'no-such-engine')).toBeNull()
  })

  it('carries the provider base URL override when one is set', async () => {
    const db = await createTestDb()
    process.env.POSTNIFY_API_URL = 'https://self-hosted.example/api'
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.baseUrl).toBe('https://self-hosted.example/api')
  })
})

describe('getStoredEngineCredential', () => {
  it('returns the row without decrypting it', async () => {
    // The admin UI needs "is a key set, and since when" — it has no business
    // decrypting one to render a masked placeholder.
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    const stored = await getStoredEngineCredential(db, PROVIDER)
    expect(stored?.value).not.toContain(LIVE_KEY)
    expect(stored?.updatedAt).toBeTruthy()
  })

  it('returns null when nothing is stored', async () => {
    const db = await createTestDb()
    expect(await getStoredEngineCredential(db, PROVIDER)).toBeNull()
  })
})

describe('clearEngineCredential', () => {
  it('drops the row and hands control back to the environment', async () => {
    const db = await createTestDb()
    await saveEngineCredential(db, PROVIDER, LIVE_KEY)
    await clearEngineCredential(db, PROVIDER)
    expect(await rawRow(db, PROVIDER)).toBeNull()
    const resolved = await resolveEngineCredential(db, PROVIDER)
    expect(resolved?.secret).toBe('pos_env_key')
    expect(resolved?.source).toBe('env')
  })
})
