import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { photos, products, socialAccounts, teamMembers, unggahans } from '@/db/schema'
import { createUnggahan, listUnggahans, updateUnggahan, type UnggahanInput } from '@/lib/api-unggahan'

type Db = Awaited<ReturnType<typeof createTestDb>>

async function seedItem(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(photos).values({ id, filename: `pic-${id}.jpg`, affiliateLink: '' })
  return id
}

async function seedAccount(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(socialAccounts).values({ id, name: '@livou', platform: 'tiktok' })
  return id
}

async function seedProduct(db: Db): Promise<string> {
  const id = nanoid()
  await db.insert(products).values({
    id,
    brand: 'Livou',
    name: 'Produk Uji',
    photoFilename: `prod-${id}.jpg`,
    shopeeLink: 'https://shopee.co.id/x',
    picName: 'Sinta',
  })
  return id
}

async function seedMember(db: Db, name: string, over: Partial<typeof teamMembers.$inferInsert> = {}): Promise<string> {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name, type: 'staff', ...over })
  return id
}

async function seedUnggahan(db: Db, over: Partial<UnggahanInput> = {}): Promise<string> {
  return createUnggahan(db, {
    photoId: await seedItem(db),
    platform: 'tiktok',
    socialAccountId: await seedAccount(db),
    linkUpload: 'https://www.tiktok.com/@livou/video/1',
    productIds: [await seedProduct(db)],
    ...over,
  })
}

describe('PIC anggota tim pada Unggahan', () => {
  it('stores the PIC member and enriches the list view with their name', async () => {
    const db = await createTestDb()
    const memberId = await seedMember(db, 'Sinta Dewi')
    const id = await seedUnggahan(db, { picMemberId: memberId })

    const row = (await listUnggahans(db)).find((r) => r.id === id)!
    expect(row.picMemberId).toBe(memberId)
    expect(row.picName).toBe('Sinta Dewi')
  })

  it('changes and clears the PIC on update', async () => {
    const db = await createTestDb()
    const a = await seedMember(db, 'Sinta Dewi')
    const b = await seedMember(db, 'Rian Agent', { type: 'agent' })
    const id = await seedUnggahan(db, { picMemberId: a })

    await updateUnggahan(db, id, { picMemberId: b })
    expect((await listUnggahans(db)).find((r) => r.id === id)!.picName).toBe('Rian Agent')

    await updateUnggahan(db, id, { picMemberId: null })
    const row = (await listUnggahans(db)).find((r) => r.id === id)!
    expect(row.picMemberId).toBeNull()
    expect(row.picName).toBeNull()
  })

  it('keeps legacy rows (no PIC) listing null without error', async () => {
    const db = await createTestDb()
    await db.insert(unggahans).values({
      id: nanoid(),
      photoId: await seedItem(db),
      platform: 'tiktok',
      socialAccountId: await seedAccount(db),
      linkUpload: 'https://www.tiktok.com/@livou/video/2',
      uploadedAt: '2026-08-20',
    })

    const row = (await listUnggahans(db))[0]
    expect(row.picMemberId).toBeNull()
    expect(row.picName).toBeNull()
  })

  it('still resolves the name of a deactivated member (attribution history)', async () => {
    const db = await createTestDb()
    const memberId = await seedMember(db, 'Mantan Staf', { status: 'inactive' })
    const id = await seedUnggahan(db, { picMemberId: memberId })

    expect((await listUnggahans(db)).find((r) => r.id === id)!.picName).toBe('Mantan Staf')
  })
})
