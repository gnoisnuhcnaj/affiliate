import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { and, eq } from 'drizzle-orm'
import { accounts, autoScheduleQueue, autoScheduleStages, bufferConnections, contentSlides, contents } from '@/db/schema'
import { ensureStages } from '@/lib/publication-stages'
import { getPublicationCalendar } from '@/lib/publication-calendar'
import { normalizeFutureScheduledAt, publicationCalendarMonthRange } from '@/lib/publication-scheduling'

const future = '2099-11-01T17:00:00.000Z'

describe('publication scheduling helpers', () => {
  it('requires an explicit valid future ISO instant and normalizes it to UTC', () => {
    expect(normalizeFutureScheduledAt(future, Date.parse('2099-01-01T00:00:00Z'))).toBe(future)
    expect(normalizeFutureScheduledAt('2099-11-01T17:00:00')).toBeNull()
    expect(normalizeFutureScheduledAt('2099-02-30T17:00:00Z')).toBeNull()
    expect(normalizeFutureScheduledAt('2020-01-01T00:00:00Z')).toBeNull()
  })

  it('bounds a month by WIB midnight and uses an exclusive next-month boundary', () => {
    expect(publicationCalendarMonthRange('2026-11')).toEqual({ start: '2026-10-31T17:00:00.000Z', end: '2026-11-30T17:00:00.000Z' })
    expect(publicationCalendarMonthRange('2026-13')).toBeNull()
  })
})

describe('getPublicationCalendar', () => {
  it('returns only scheduled main stages on the queue account and pinned Buffer connection', async () => {
    const db = await createTestDb()
    const accountId = nanoid()
    const connectionId = nanoid()
    await db.insert(bufferConnections).values({ id: connectionId, organizationId: nanoid(), organizationName: 'Team', ownerAccountId: nanoid(), credentialEncrypted: 'encrypted' })
    const otherConnectionId = nanoid()
    await db.insert(bufferConnections).values({ id: otherConnectionId, organizationId: nanoid(), organizationName: 'Other', ownerAccountId: nanoid(), credentialEncrypted: 'encrypted' })
    await db.insert(accounts).values({ id: accountId, platform: 'threads', username: 'calendar', automateTool: 'buffer', postnifyIntegrationId: 'channel', bufferConnectionId: connectionId })
    await db.insert(contents).values([{ id: 'in-month', filename: 'cover.jpg', contentCode: '001-C' }, { id: 'out-month', filename: 'other.jpg' }])
    await db.insert(contentSlides).values({ id: 'slide', contentId: 'in-month', filename: 'slide.jpg', position: 2 })
    await db.insert(autoScheduleQueue).values([
      { id: 'queue-a', contentId: 'in-month', accountId, platform: 'threads', caption: 'A', scheduledFor: '2099-11-01' },
      { id: 'queue-b', contentId: 'out-month', accountId, platform: 'threads', caption: 'B', scheduledFor: '2099-12-01' },
    ])
    await ensureStages(db, 'queue-a', 'threads')
    await ensureStages(db, 'queue-b', 'threads')
    await db.update(autoScheduleStages).set({ status: 'progress', providerId: 'buffer', providerAccountId: 'channel', providerOrganizationId: 'org', bufferConnectionId: connectionId, scheduledAt: future }).where(and(eq(autoScheduleStages.queueId, 'queue-a'), eq(autoScheduleStages.kind, 'main')))
    await db.update(autoScheduleStages).set({ scheduledAt: '2099-12-01T17:00:00.000Z', status: 'progress', providerId: 'buffer', providerAccountId: 'channel', bufferConnectionId: connectionId }).where(and(eq(autoScheduleStages.queueId, 'queue-b'), eq(autoScheduleStages.kind, 'main')))
    const otherAccountId = nanoid()
    await db.insert(accounts).values({ id: otherAccountId, platform: 'threads', username: 'other' })
    await db.insert(autoScheduleQueue).values({ id: 'queue-other-account', contentId: 'out-month', accountId: otherAccountId, platform: 'threads', caption: 'Other', scheduledFor: '2099-11-01' })
    await ensureStages(db, 'queue-other-account', 'threads')
    await db.update(autoScheduleStages).set({ scheduledAt: future, status: 'progress', providerId: 'buffer', providerAccountId: 'channel', bufferConnectionId: otherConnectionId }).where(and(eq(autoScheduleStages.queueId, 'queue-other-account'), eq(autoScheduleStages.kind, 'main')))
    const result = await getPublicationCalendar(db, 'queue-a', '2099-11')
    expect(result).toEqual({ account: { id: accountId, username: 'calendar', identity: 'calendar', platform: 'threads' }, entries: [{ queueId: 'queue-a', contentId: 'in-month', contentCode: '001-C', scheduledAt: future, status: 'progress', thumbnailUrl: '/photos/cover.jpg' }] })
    // The same account and channel on a different pinned connection cannot leak into this calendar.
    await db.update(autoScheduleStages).set({ bufferConnectionId: otherConnectionId }).where(eq(autoScheduleStages.queueId, 'queue-a'))
    expect((await getPublicationCalendar(db, 'queue-a', '2099-11'))?.entries).toEqual([])
    await db.update(autoScheduleStages).set({ bufferConnectionId: connectionId, scheduledAt: '2099-10-31T17:00:00.000Z' }).where(eq(autoScheduleStages.queueId, 'queue-a'))
    expect((await getPublicationCalendar(db, 'queue-a', '2099-11'))?.entries).toHaveLength(1)
    await db.update(autoScheduleStages).set({ scheduledAt: '2099-11-30T17:00:00.000Z' }).where(eq(autoScheduleStages.queueId, 'queue-a'))
    expect((await getPublicationCalendar(db, 'queue-a', '2099-11'))?.entries).toEqual([])
  })
})
