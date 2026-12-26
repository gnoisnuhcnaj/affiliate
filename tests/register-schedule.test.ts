import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleQueue,
  autoScheduleStages,
  contentProducts,
  contents,
  iamApplications,
  iamOrganizations,
  productAffiliateLinks,
  products,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { setIdentityCrossPostPrefs } from '@/lib/account-crosspost-prefs'
import { pollDueMobileUploadJobs } from '@/lib/mobile-upload-runner'
import { scheduleSelectedPlatforms } from '@/lib/publication-schedule-selected'
import { getRegisterScheduleMonth } from '@/lib/register-schedule-calendar'
import { buildRegisterDaySlots } from '@/lib/register-schedule-day'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>
const NOW = Date.parse('2099-12-05T07:30:00+07:00')
const wib = (value: string) => new Date(`${value}:00+07:00`).toISOString()

async function seed(db: TestDb) {
  const workspaceId = 'ws-reg'
  const bridgeId = 'R'.repeat(21)
  await db.insert(iamOrganizations).values({ id: 'org-r', name: 'Livou' })
  await db.insert(iamApplications).values({ id: 'app-r', name: 'App' })
  await db.insert(workspaces).values({ id: workspaceId, organizationId: 'org-r', applicationId: 'app-r', name: 'Kantor', active: true })
  await db.insert(workspaceBridges).values({ id: bridgeId, workspaceId, name: 'PC', hostId: 'h', credentialHash: createHash('sha256').update('x').digest('hex') })
  await db.insert(workspaceDevices).values({ id: 'hp-1', workspaceId, bridgeId, serial: 'SER-1', name: 'HP Kantor', state: 'device' })
  await db.insert(products).values({ id: 'p1', workspaceId, brand: 'Livou', name: 'Serum', photoFilename: 'p.jpg', shopeeLink: 'https://shopee.co.id/product/1/2', picName: 'A' })
  await db.insert(accounts).values([
    ...(['tiktok', 'instagram', 'facebook', 'shopee', 'threads'] as const).map((platform) => ({
      id: `a-${platform}`, platform, username: 'livoudaily', groupName: 'Livou Daily', tiktokCartStatus: 'ready',
    })),
    { id: 'b-tiktok', platform: 'tiktok', username: 'livouhome' },
  ])
  await db.insert(productAffiliateLinks).values({ id: 'l1', productId: 'p1', affiliateAccountId: 'a-shopee', platform: 'shopee', link: 'https://s.shopee.co.id/aff' })
  await assignAccountIdentityToDevice(db, workspaceId, { deviceId: 'hp-1', identityUsername: 'livoudaily', slotNumber: 1 })
  await assignAccountIdentityToDevice(db, workspaceId, { deviceId: 'hp-1', identityUsername: 'livouhome', slotNumber: 2 })
  const content = async (id: string, code: string, accountUsername: string) => {
    await db.insert(contents).values({ id, workspaceId, contentCode: code, jenis: 'reel', filename: '', videoFilename: `contents/${code}/v.mp4`, accountUsername })
    await db.insert(contentProducts).values({ id: `cp-${id}`, workspaceId, contentId: id, productId: 'p1', position: 1, productName: 'Serum', brand: 'Livou', shopeeLink: 'https://shopee.co.id/product/1/2', affiliateLink: '' })
    await db.insert(autoSchedulePublications).values({ id: `pub-${id}`, contentId: id, caption: 'Caption', commentText: 'Beli di sini', commentBlocks: [], revision: 1 })
  }
  await content('c1', '001-R', 'livou daily')
  return { content, scope: { workspaceId, bridgeId, generation: 1 } }
}

describe('scheduleSelectedPlatforms', () => {
  it('schedules only the ticked platforms and leaves the rest open', async () => {
    const db = await createTestDb()
    await seed(db)
    const result = await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['tiktok', 'shopee'], startScheduledAt: wib('2099-12-05T09:00') }, NOW)
    expect(result).toMatchObject({ ok: true, blockStartAt: wib('2099-12-05T09:00'), skippedPlatforms: [] })
    const rows = await db.select({ platform: autoScheduleQueue.platform }).from(autoScheduleQueue)
      .innerJoin(autoScheduleStages, eq(autoScheduleStages.queueId, autoScheduleQueue.id)).where(eq(autoScheduleStages.status, 'progress'))
    expect(rows.map((row) => row.platform).sort()).toEqual(['shopee', 'tiktok'])
  })

  it('posts Facebook itself when Instagram is not ticked, and never twice when it cross-posts', async () => {
    const db = await createTestDb()
    const { content } = await seed(db)
    await content('c2', '002-R', 'livou daily')
    await setIdentityCrossPostPrefs(db, { identity: 'livou daily', instagramToFacebook: true })
    const both = await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['instagram', 'facebook'] }, NOW)
    expect(both.ok && both.scheduled.map((item) => item.platform)).toEqual(['instagram'])
    const alone = await scheduleSelectedPlatforms(db, { contentId: 'c2', platforms: ['facebook'] }, NOW)
    expect(alone.ok && alone.scheduled.map((item) => item.platform)).toEqual(['facebook'])
  })

  it('refuses Shopee without an active cart', async () => {
    const db = await createTestDb()
    await seed(db)
    await db.update(accounts).set({ tiktokCartStatus: 'not_ready' }).where(eq(accounts.id, 'a-shopee'))
    expect(await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['shopee'] }, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/Keranjang Shopee/) })
  })

  it('keeps the phone schedule when Threads cannot go out, and says why', async () => {
    const db = await createTestDb()
    await seed(db)
    const result = await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['tiktok', 'threads'] }, NOW)
    expect(result.ok && result.scheduled.map((item) => item.platform)).toEqual(['tiktok'])
    expect(result.ok && result.skippedPlatforms).toEqual([{ platform: 'threads', reason: expect.any(String) }])
    // Threads alone has nothing else to fall back on, so it is a plain refusal.
    expect((await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['threads'] }, NOW)).ok).toBe(false)
  })

  it('reports a clash with another Akun on the same phone and schedules nothing', async () => {
    const db = await createTestDb()
    const { content } = await seed(db)
    await content('c9', '009-R', 'livouhome')
    expect((await scheduleSelectedPlatforms(db, { contentId: 'c9', platforms: ['tiktok'], startScheduledAt: wib('2099-12-05T10:00') }, NOW)).ok).toBe(true)
    expect(await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['tiktok', 'instagram'], startScheduledAt: wib('2099-12-05T10:00') }, NOW)).toMatchObject({ ok: false, statusCode: 409 })
  })

  it('sends TikTok organic, Instagram caption only, and Facebook with its link comment', async () => {
    const db = await createTestDb()
    const { scope } = await seed(db)
    await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['tiktok', 'instagram', 'facebook'], startScheduledAt: wib('2099-12-05T09:00') }, NOW)
    const jobs = []
    for (const minute of ['01', '16', '31']) {
      jobs.push(...await pollDueMobileUploadJobs(db, scope, ['SER-1'], Date.parse(`2099-12-05T09:${minute}:00+07:00`)))
      await db.update(workspaceDevices).set({ activeJobId: null, leaseExpiresAt: null })
    }
    const by = Object.fromEntries(jobs.map((job) => [job.platform, job]))
    expect(by.tiktok?.productNames).toEqual([])
    expect(by.instagram?.commentText).toBeUndefined()
    expect(by.facebook?.commentText).toBe('Beli di sini\n\nSerum: https://s.shopee.co.id/aff')
  })
})

describe('getRegisterScheduleMonth', () => {
  it('shows own plans, other Akun on the phone, manual uploads, and skips taken hours', async () => {
    const db = await createTestDb()
    const { content } = await seed(db)
    await content('c2', '002-R', 'livouhome')
    await content('c3', '003-R', 'livou daily')
    await scheduleSelectedPlatforms(db, { contentId: 'c1', platforms: ['tiktok', 'instagram'], startScheduledAt: wib('2099-12-05T08:00') }, NOW)
    await scheduleSelectedPlatforms(db, { contentId: 'c2', platforms: ['tiktok'], startScheduledAt: wib('2099-12-05T09:00') }, NOW)
    await db.insert(unggahans).values([
      { id: 'u1', contentId: 'c3', platform: 'tiktok', socialAccountId: 'a-tiktok', linkUpload: 'https://tiktok.com/1', uploadedAt: '2099-12-04' },
      { id: 'u2', contentId: 'c3', platform: 'threads', socialAccountId: 'a-threads', linkUpload: 'https://threads.net/1', uploadedAt: wib('2099-12-04T19:20') },
      { id: 'u3', contentId: 'c3', platform: 'instagram', socialAccountId: 'a-instagram', linkUpload: 'https://instagram.com/1', uploadedAt: '2099-11-30' },
    ])
    const month = await getRegisterScheduleMonth(db, 'Livou Daily', '2099-12', NOW)
    expect(month?.deviceName).toBe('HP Kantor')
    expect(month?.entries.map((entry) => [entry.contentCode, entry.status, entry.own, entry.timeKnown, entry.platforms])).toEqual([
      ['003-R', 'published', true, false, ['tiktok']],
      ['003-R', 'published', true, true, ['threads']],
      ['001-R', 'scheduled', true, true, ['tiktok', 'instagram']],
      ['002-R', 'scheduled', false, true, ['tiktok']],
    ])
    expect(month?.nextSlot).toBe(wib('2099-12-05T10:00'))

    const past = buildRegisterDaySlots(month!.entries, '2099-12-04', NOW)
    expect(past.map((row) => row.time)).toEqual([null, '19:00'])
    const today = buildRegisterDaySlots(month!.entries, '2099-12-05', NOW)
    expect(today.filter((row) => row.entries.length > 0).map((row) => row.time)).toEqual(['08:00', '09:00'])
  })

  it('returns nothing for an unknown Akun', async () => {
    const db = await createTestDb()
    await seed(db)
    expect(await getRegisterScheduleMonth(db, 'bukan akun', '2099-12', NOW)).toBeNull()
  })
})
