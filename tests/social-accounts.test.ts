import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import {
  createSocialAccount,
  deleteSocialAccount,
  listSocialAccounts,
  updateSocialAccount,
  validateSocialAccount,
} from '@/lib/api-social-accounts'

describe('validateSocialAccount', () => {
  it('requires a name, one of five platforms, and a handler type', () => {
    expect(validateSocialAccount({ name: '', platform: 'instagram', handledBy: 'staff' })).toBe('Nama wajib diisi')
    expect(validateSocialAccount({ name: '@livou', platform: 'whatsapp', handledBy: 'staff' })).toBe(
      'Platform harus threads, facebook, instagram, tiktok, atau shopee',
    )
    expect(validateSocialAccount({ name: '@livou', platform: 'tiktok', handledBy: 'robot' })).toBe(
      'Penangan harus agent atau staff',
    )
    expect(validateSocialAccount({ name: '@livou', platform: 'threads', handledBy: 'agent' })).toBeNull()
    expect(validateSocialAccount({ name: '@livou', platform: 'shopee', handledBy: 'staff' })).toBeNull()
  })
})

describe('createSocialAccount', () => {
  it('creates an active account defaulting to staff handling', async () => {
    const db = await createTestDb()
    const id = await createSocialAccount(db, { name: ' @livougroup ', platform: 'instagram', handledBy: 'staff' })
    const row = (await listSocialAccounts(db)).find((a) => a.id === id)
    expect(row?.name).toBe('@livougroup') // trimmed
    expect(row?.platform).toBe('instagram')
    expect(row?.handledBy).toBe('staff')
    expect(row?.status).toBe('active')
    expect(row?.notes).toBeNull()
  })

  it('rejects a duplicate case-insensitively within the same platform', async () => {
    const db = await createTestDb()
    await createSocialAccount(db, { name: '@livougroup', platform: 'tiktok', handledBy: 'staff' })
    expect(await createSocialAccount(db, { name: '@LivouGroup', platform: 'tiktok', handledBy: 'agent' })).toBeNull()
    // Same handle on another platform is fine — they are different accounts.
    expect(await createSocialAccount(db, { name: '@livougroup', platform: 'instagram', handledBy: 'staff' })).toBeTruthy()
  })
})

describe('updateSocialAccount', () => {
  it('pauses without deleting and can re-hand to an agent', async () => {
    const db = await createTestDb()
    const id = (await createSocialAccount(db, { name: '@fb-page', platform: 'facebook', handledBy: 'staff' }))!
    await updateSocialAccount(db, id, { status: 'paused', handledBy: 'agent', notes: 'dipindah ke Hermes' })

    const rows = await listSocialAccounts(db)
    expect(rows).toHaveLength(1) // still there
    expect(rows[0].status).toBe('paused')
    expect(rows[0].handledBy).toBe('agent')
    expect(rows[0].notes).toBe('dipindah ke Hermes')
  })
})

describe('deleteSocialAccount', () => {
  it('removes an unused account', async () => {
    const db = await createTestDb()
    const id = (await createSocialAccount(db, { name: '@temp', platform: 'threads', handledBy: 'staff' }))!
    const result = await deleteSocialAccount(db, id)
    expect(result.ok).toBe(true)
    expect(await listSocialAccounts(db)).toHaveLength(0)
  })

  // The used-account delete guard arrives with the unggahan schema (ticket 05):
  // until that table exists there is nothing an account can be "used by".
})
