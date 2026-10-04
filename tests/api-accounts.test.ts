import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accountHistory, accounts, activityLog } from '@/db/schema'
import type { DbConnection } from '@/db'
import {
  archiveAccount,
  createAccount,
  listAccounts,
  restoreAccount,
  revealAccountPassword,
  revealHistoryValue,
  updateAccount,
  validateAccount,
} from '@/lib/api-accounts'
import { createTeamMember, updateTeamMember } from '@/lib/api-team'

beforeEach(() => {
  process.env.CREDENTIALS_SECRET = 'suite-secret'
})
afterEach(() => {
  delete process.env.CREDENTIALS_SECRET
})

type TestDb = Awaited<ReturnType<typeof createTestDb>>

async function historyFor(db: DbConnection, accountId: string) {
  return db.select().from(accountHistory).where(eq(accountHistory.accountId, accountId))
}

describe('validateAccount', () => {
  it('demands the full identity on create (incl. email + password), checks enums', () => {
    expect(validateAccount({ platform: '', username: 'a' })).toMatch(/Platform/)
    expect(validateAccount({ platform: 'threads', username: ' ' })).toMatch(/Username/)
    expect(validateAccount({ platform: 'threads', username: 'a' })).toMatch(/Email/)
    expect(validateAccount({ platform: 'threads', username: 'a', email: 'a@livou.id' })).toMatch(/Password/)
    expect(validateAccount({ platform: 'threads', username: 'a', status: 'maybe', email: 'a@livou.id', password: 'p' })).toMatch(
      /Status/,
    )
    expect(
      validateAccount({ platform: 'threads', username: 'a', email: 'a@livou.id', password: 'p', handledBy: 'robot' }),
    ).toMatch(/Tipe/)
    expect(
      validateAccount({ platform: 'threads', username: 'a', email: 'a@livou.id', password: 'p', handledBy: 'staff' }),
    ).toMatch(/Tipe/) // legacy value retired in favor of 'human'
    expect(validateAccount({ platform: 'threads', username: 'a', email: 'a@livou.id', password: 'p', handledBy: 'human' })).toBeNull()
    expect(validateAccount({ platform: 'threads', username: 'a', email: 'a@livou.id', password: 'p', dailyLimit: -1 })).toMatch(
      /dailyLimit/,
    )
    expect(validateAccount({ platform: 'Gmail', username: 'a', email: 'a@b.co', password: 'p' })).toBeNull()
    expect(validateAccount({ platform: 'threads', username: 'a', email: 'a@b.co', password: 'p', dailyLimit: 50 })).toBeNull()
  })

  it('stays partial for PATCH (requireIdentity=false)', () => {
    expect(validateAccount({}, false)).toBeNull()
    expect(validateAccount({ dailyLimit: 5 }, false)).toBeNull()
  })
})

describe('createAccount', () => {
  it('creates a row and never stores the password in the clear', async () => {
    const db = await createTestDb()
    const rina = await createTeamMember(db, { name: 'Rina', type: 'human' })
    const id = await createAccount(db, {
      platform: 'instagram',
      username: '@livou.beauty',
      email: 'beauty@livou.id',
      persona: 'Ibu muda suka promo',
      picMemberId: rina,
      password: 'Sandi!234',
    })
    expect(typeof id).toBe('string')
    const row = (await listAccounts(db)).find((a) => a.username === '@livou.beauty')
    // PIC = team member FK; the member name is resolved for display AND
    // snapshotted into the legacy `pic` text.
    expect(row).toMatchObject({
      platform: 'instagram',
      email: 'beauty@livou.id',
      persona: 'Ibu muda suka promo',
      picMemberId: rina,
      pic: 'Rina',
    })
    expect(row?.hasPassword).toBe(true)
  })

  it('rejects a PIC that is not a team member (bad_pic)', async () => {
    const db = await createTestDb()
    expect(await createAccount(db, { platform: 'threads', username: 'x1', picMemberId: 'ghost' })).toBe('bad_pic')
  })

  it('rejects a duplicate case-insensitively on platform + active username only', async () => {
    const db = await createTestDb()
    await createAccount(db, { platform: 'instagram', username: 'Livou.Beauty' })
    expect(await createAccount(db, { platform: 'instagram', username: 'livou.BEAUTY' })).toBe('duplicate')
    // Different platform or archived original both allow recreation.
    expect(await createAccount(db, { platform: 'tiktok', username: 'livou.beauty' })).not.toBe('duplicate')
    const firstId = (await listAccounts(db)).find((a) => a.platform === 'instagram')!.id
    await archiveAccount(db, firstId)
    expect(await createAccount(db, { platform: 'instagram', username: 'LIVOU.beauty' })).not.toBe('duplicate')
  })

  it('allows an account without a password at the lib level (route validation enforces it)', async () => {
    const db = await createTestDb()
    await createAccount(db, { platform: 'threads', username: 'no-pass' })
    expect((await listAccounts(db)).find((a) => a.username === 'no-pass')?.hasPassword).toBe(false)
  })
})

describe('updateAccount writes Riwayat Akun per changed field', () => {
  async function seedOne(db: TestDb, andi?: string) {
    return createAccount(db, {
      platform: 'threads',
      username: 'agent01',
      email: 'old@livou.id',
      ...(andi ? { picMemberId: andi } : {}),
      password: 'OldPass!1',
    }) as Promise<string>
  }

  it('writes one history row per real change with plaintext old→new', async () => {
    const db = await createTestDb()
    const andi = await createTeamMember(db, { name: 'Andi', type: 'human' })
    const budi = await createTeamMember(db, { name: 'Budi', type: 'human' })
    const id = await seedOne(db, andi)
    await updateAccount(db, id, { email: 'old@livou.id', picMemberId: budi })
    const rows = await historyFor(db, id)
    const byField = Object.fromEntries(rows.map((r) => [r.field, r]))
    expect(rows.map((r) => r.field).sort()).toEqual(['pic'])
    expect(byField['pic']).toMatchObject({ oldValue: 'Andi', newValue: 'Budi' })
    // Renaming the member propagates to the resolved display, FK untouched.
    await updateTeamMember(db, budi, { name: 'Budi S.' })
    expect((await listAccounts(db)).find((a) => a.id === id)?.pic).toBe('Budi S.')
  })

  it('clearing the PIC writes one history row to null', async () => {
    const db = await createTestDb()
    const andi = await createTeamMember(db, { name: 'Andi', type: 'human' })
    const id = await seedOne(db, andi)
    await updateAccount(db, id, { picMemberId: null })
    const rows = await historyFor(db, id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ field: 'pic', oldValue: 'Andi', newValue: null })
  })

  it('stores old AND new passwords encrypted for a password change', async () => {
    const db = await createTestDb()
    const id = await seedOne(db)
    await updateAccount(db, id, { password: 'NewPass!2' })
    const rows = await historyFor(db, id)
    expect(rows.map((r) => r.field)).toEqual(['password'])
    expect(rows[0].oldValue).toMatch(/^v1:/)
    expect(rows[0].newValue).toMatch(/^v1:/)
    expect(rows[0].oldValue).not.toContain('OldPass')
    expect(rows[0].newValue).not.toContain('NewPass')
  })

  it('records clearing a password as encrypted old → null', async () => {
    const db = await createTestDb()
    const id = await seedOne(db)
    await updateAccount(db, id, { password: null })
    const rows = await historyFor(db, id)
    expect(rows.map((r) => r.field)).toEqual(['password'])
    expect(rows[0].oldValue).toMatch(/^v1:/)
    expect(rows[0].newValue).toBeNull()
  })

  it('does not write a fake row when resaving the SAME password + PIC', async () => {
    // AES-GCM randomizes the IV, so ciphertext comparison would always differ.
    const db = await createTestDb()
    const andi = await createTeamMember(db, { name: 'Andi', type: 'human' })
    const id = await seedOne(db, andi)
    await updateAccount(db, id, { password: 'OldPass!1', picMemberId: andi })
    expect(await historyFor(db, id)).toHaveLength(0)
  })

  it('returns not_found for a missing account and duplicate for clashing rename', async () => {
    const db = await createTestDb()
    expect(await updateAccount(db, nanoid(), { picMemberId: 'x' })).toBe('not_found')
    const id = await seedOne(db)
    await createAccount(db, { platform: 'threads', username: 'agent02' })
    expect(await updateAccount(db, id, { username: 'AGENT02' })).toBe('duplicate')
    // Renaming to itself (same value) is a no-op, not a clash.
    expect(await updateAccount(db, id, { username: 'agent01' })).toBe('ok')
    expect(await historyFor(db, id)).toHaveLength(0)
  })

  it('updates dailyLimit nullability when leaving the agent role', async () => {
    const db = await createTestDb()
    const id = await seedOne(db)
    await updateAccount(db, id, { dailyLimit: null })
    expect((await listAccounts(db)).find((a) => a.id === id)?.dailyLimit).toBeNull()
    await updateAccount(db, id, { dailyLimit: 30 })
    expect((await listAccounts(db)).find((a) => a.id === id)?.dailyLimit).toBe(30)
  })
})

describe('archive & restore', () => {
  it('archives with an archivedAt history entry and hides from dedupe', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'shopee', username: 'komisi' })
    await archiveAccount(db, id)
    const view = (await listAccounts(db)).find((a) => a.id === id)
    expect(view?.archivedAt).toBeTruthy()
    const rows = await historyFor(db, id)
    expect(rows.at(-1)?.field).toBe('archivedAt')
    expect(rows.at(-1)?.oldValue).toBeNull()
    expect(rows.at(-1)?.newValue).toBe(view?.archivedAt ?? null)
    expect(await createAccount(db, { platform: 'shopee', username: 'KOMISI' })).not.toBe('duplicate')
  })

  it('restore clears archivedAt (with history) unless the login clashes', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'shopee', username: 'komisi' })
    await archiveAccount(db, id)
    expect(await restoreAccount(db, id)).toBe('ok')

    await archiveAccount(db, id)
    await createAccount(db, { platform: 'shopee', username: 'komisi' })
    expect(await restoreAccount(db, id)).toBe('conflict')
  })

  it('returns not_found for unknown ids', async () => {
    const db = await createTestDb()
    expect(await archiveAccount(db, nanoid())).toBe('not_found')
    expect(await restoreAccount(db, nanoid())).toBe('not_found')
  })
})

describe('reveal flows log who opened what', () => {
  it('reveals the live password decrypted and logs revealedBy', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'threads', username: 'agent01', password: 'Secret!9' })
    expect(await revealAccountPassword(db, id, 'Rina')).toBe('Secret!9')
    const events = await db.select().from(activityLog)
    const event = events.find((e) => e.event === 'account_password_revealed')
    expect(event).toBeTruthy()
    const detail = JSON.parse(event!.detail!)
    expect(detail).toMatchObject({ accountId: id, revealedBy: 'Rina' })
  })

  it('refuses revealing when there is no stored password', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'threads', username: 'bare' })
    expect(await revealAccountPassword(db, id, 'Rina')).toBeNull()
  })

  it('decrypts a historical password pair through the same audit trail', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'threads', username: 'agent01', password: 'First!1' })
    await updateAccount(db, id, { password: 'Second!2' })
    const historyRow = (await historyFor(db, id)).find((r) => r.field === 'password')!
    const revealed = await revealHistoryValue(db, historyRow.id, 'Budi')
    expect(revealed).toEqual({ oldValue: 'First!1', newValue: 'Second!2' })
    const events = await db.select().from(activityLog)
    expect(events.some((e) => e.event === 'account_history_password_revealed')).toBe(true)
  })
})

describe('listAccounts exposes the publishing-engine connection', () => {
  it('reports an unlinked account as unknown with no mapping', async () => {
    const db = await createTestDb()
    await createAccount(db, { platform: 'threads', username: 'plain' })

    const view = (await listAccounts(db)).find((a) => a.username === 'plain')

    expect(view?.automateToolAccountId).toBeNull()
    expect(view?.automateToolStatus).toBe('unknown')
    expect(view?.automateToolCheckedAt).toBeNull()
  })

  it('carries a mapping and a verified status through to the client', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'threads', username: 'linked' })
    await db
      .update(accounts)
      .set({
        postnifyIntegrationId: 'integ-1',
        postnifyStatus: 'connected',
        postnifyCheckedAt: '2026-09-08T00:00:00.000Z',
      })
      .where(eq(accounts.id, id))

    const view = (await listAccounts(db)).find((a) => a.id === id)

    expect(view?.automateToolAccountId).toBe('integ-1')
    expect(view?.automateToolStatus).toBe('connected')
    expect(view?.automateToolCheckedAt).toBe('2026-09-08T00:00:00.000Z')
  })

  it('keeps broken distinct from unknown — the UI must not merge them', async () => {
    const db = await createTestDb()
    const id = await createAccount(db, { platform: 'threads', username: 'stale' })
    await db
      .update(accounts)
      .set({ postnifyIntegrationId: 'integ-2', postnifyStatus: 'broken' })
      .where(eq(accounts.id, id))

    const view = (await listAccounts(db)).find((a) => a.id === id)

    expect(view?.automateToolStatus).toBe('broken')
  })
})
