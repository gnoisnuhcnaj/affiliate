import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { contents, socialAccounts, teamMembers, unggahans } from '@/db/schema'
import { deleteContent } from '@/lib/api-contents'
import { deleteSocialAccount } from '@/lib/api-social-accounts'
import {
  createUnggahan,
  deleteUnggahan,
  detectPlatform,
  listUnggahans,
  suggestSocialAccountHandle,
  updateUnggahan,
  validateUnggahan,
} from '@/lib/api-unggahan'

async function seedStaff(db: Awaited<ReturnType<typeof createTestDb>>) {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name: 'Rina', type: 'staff' })
  return id
}

async function seedContent(db: Awaited<ReturnType<typeof createTestDb>>, name = 'Poster Gajian') {
  const picId = await seedStaff(db)
  const id = nanoid()
  await db.insert(contents).values({ id, name, type: 'single_photo', photoFilename: `${id}.jpg`, picId })
  return id
}

async function seedAccount(
  db: Awaited<ReturnType<typeof createTestDb>>,
  name = '@livougroup',
  platform = 'tiktok',
) {
  const id = nanoid()
  await db.insert(socialAccounts).values({ id, name, platform })
  return id
}

describe('detectPlatform', () => {
  it('maps hosts to the five platforms', () => {
    expect(detectPlatform('https://www.threads.net/@livou/post/123')).toBe('threads')
    expect(detectPlatform('https://www.threads.com/@livou/post/123')).toBe('threads')
    expect(detectPlatform('https://www.facebook.com/watch/?v=9')).toBe('facebook')
    expect(detectPlatform('https://fb.watch/abc/')).toBe('facebook')
    expect(detectPlatform('https://www.instagram.com/p/Cxyz/')).toBe('instagram')
    expect(detectPlatform('https://vt.tiktok.com/ZSabc/')).toBe('tiktok')
    expect(detectPlatform('https://www.tiktok.com/@livou/video/7123')).toBe('tiktok')
    expect(detectPlatform('https://vt.tiktokv.com/share/abc')).toBe('tiktok')
    expect(detectPlatform('https://s.shopee.co.id/abc')).toBe('shopee')
    expect(detectPlatform('https://live.shopee.co.id/pc/video?itemId=1')).toBe('shopee')
    expect(detectPlatform('https://shopee.id/video/xyz')).toBe('shopee')
  })

  it('returns null for unknown hosts and garbage', () => {
    expect(detectPlatform('https://x.com/status/1')).toBeNull()
    expect(detectPlatform('bukan-url')).toBeNull()
    expect(detectPlatform('')).toBeNull()
  })
})

describe('suggestSocialAccountHandle', () => {
  it('extracts @handle when the URL path carries one', () => {
    expect(suggestSocialAccountHandle('https://www.tiktok.com/@livougroup/video/7123')).toBe('@livougroup')
    expect(suggestSocialAccountHandle('https://www.threads.net/@promo.livou/post/9')).toBe('@promo.livou')
  })

  it('suggests bare profile segments on Facebook/Instagram, skipping reserved paths', () => {
    expect(suggestSocialAccountHandle('https://www.instagram.com/livou.group/')).toBe('@livou.group')
    expect(suggestSocialAccountHandle('https://www.facebook.com/livougroup/reel/123')).toBe('@livougroup')
    expect(suggestSocialAccountHandle('https://www.instagram.com/p/Cxyz/')).toBeNull() // post path
    expect(suggestSocialAccountHandle('https://www.facebook.com/people/Nama/12345')).toBeNull()
  })

  it('returns null when the path has no handle segment', () => {
    expect(suggestSocialAccountHandle('https://fb.watch/abc/')).toBeNull() // share host, opaque ID
    expect(suggestSocialAccountHandle('https://www.tiktok.com/live/encodes/1')).toBeNull()
    expect(suggestSocialAccountHandle('bukan-url')).toBeNull()
  })
})

describe('validateUnggahan', () => {
  it('requires content, account, link, and a known platform', () => {
    expect(validateUnggahan({ contentId: '', socialAccountId: 'a', linkUpload: 'https://x', platform: 'tiktok' })).toBe(
      'Content wajib dipilih',
    )
    expect(validateUnggahan({ contentId: 'c', socialAccountId: '', linkUpload: 'https://x', platform: 'tiktok' })).toBe(
      'Akun sosmed wajib dipilih',
    )
    expect(validateUnggahan({ contentId: 'c', socialAccountId: 'a', linkUpload: '', platform: 'tiktok' })).toBe(
      'Link upload wajib diisi',
    )
    expect(validateUnggahan({ contentId: 'c', socialAccountId: 'a', linkUpload: 'https://x', platform: 'myspace' })).toBe(
      'Platform harus threads, facebook, instagram, tiktok, atau shopee',
    )
  })

  it('rejects links that are not URLs or clearly from another platform', () => {
    expect(validateUnggahan({ contentId: 'c', socialAccountId: 'a', linkUpload: 'bukan url', platform: 'tiktok' })).toBe(
      'Link upload harus URL postingan yang valid',
    )
    expect(validateUnggahan({ contentId: 'c', socialAccountId: 'a', linkUpload: 'https://www.tiktok.com/@a/video/1', platform: 'threads' })).toBe(
      'Link bukan berasal dari platform yang dipilih',
    )
    // Detection is a UX assist, never a gate — unrecognized hosts (shorteners)
    // pass so the staff's manual platform choice stands.
    expect(validateUnggahan({ contentId: 'c', socialAccountId: 'a', linkUpload: 'https://shp.ee/abc123', platform: 'shopee' })).toBeNull()
    expect(validateUnggahan({ contentId: 'c', socialAccountId: 'a', linkUpload: 'https://bit.ly/xyz', platform: 'facebook' })).toBeNull()
  })

  it('accepts a valid unggahan with or without explicit date', () => {
    expect(
      validateUnggahan({
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.tiktok.com/@livou/video/1',
        platform: 'tiktok',
      }),
    ).toBeNull()
    expect(
      validateUnggahan({
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.instagram.com/reel/abc/',
        platform: 'instagram',
        uploadedAt: '2026-08-25',
      }),
    ).toBeNull()
  })

  it('rejects an invalid uploadedAt date string', () => {
    expect(
      validateUnggahan({
        contentId: 'c',
        socialAccountId: 'a',
        linkUpload: 'https://www.tiktok.com/@a/video/1',
        platform: 'tiktok',
        uploadedAt: 'besok',
      }),
    ).toBe('Tanggal upload tidak valid')
  })
})

describe('createUnggahan + listUnggahans', () => {
  it('records an unggahan and joins content/account info in the view', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)

    const id = await createUnggahan(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@livougroup/video/7123',
      notes: 'reel perdana',
    })
    expect(id).toBeTruthy()

    const view = (await listUnggahans(db)).find((u) => u.id === id)
    expect(view?.contentName).toBe('Poster Gajian')
    expect(view?.accountName).toBe('@livougroup')
    expect(view?.handledBy).toBe('staff')
    expect(view?.platform).toBe('tiktok')
    expect(view?.uploadedAt).toBeTruthy() // defaulted to today
  })

  it('allows reposting the same content to the same platform (no dedupe)', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    const input = {
      contentId,
      platform: 'tiktok' as const,
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@livou/video/1',
    }
    const first = await createUnggahan(db, input)
    const second = await createUnggahan(db, { ...input, linkUpload: 'https://www.tiktok.com/@livou/video/2' })
    expect(first).toBeTruthy()
    expect(second).toBeTruthy()
    expect((await listUnggahans(db)).length).toBe(2)
  })
})

describe('updateUnggahan', () => {
  it('edits link, date, account, and notes; keeps untouched fields', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accA = await seedAccount(db, '@a', 'instagram')
    const accB = await seedAccount(db, '@b', 'instagram')
    const id = (await createUnggahan(db, {
      contentId,
      platform: 'instagram',
      socialAccountId: accA,
      linkUpload: 'https://www.instagram.com/p/A1/',
      notes: 'lama',
    }))!

    await updateUnggahan(db, id, {
      socialAccountId: accB,
      linkUpload: 'https://www.instagram.com/p/B2/',
      uploadedAt: '2026-08-20',
      notes: 'baru',
    })
    const view = (await listUnggahans(db)).find((u) => u.id === id)
    expect(view?.accountName).toBe('@b')
    expect(view?.linkUpload).toContain('/p/B2/')
    expect(view?.uploadedAt).toBe('2026-08-20')
    expect(view?.notes).toBe('baru')
  })
})

describe('deleteUnggahan', () => {
  it('removes one unggahan row only', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    const id = (await createUnggahan(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/1',
    }))!
    await deleteUnggahan(db, id)
    expect(await listUnggahans(db)).toHaveLength(0)
    void unggahans
  })
})

describe('delete guards', () => {
  it('refuses deleting a Content still referenced by unggahan, allows after removal', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    const uggId = (await createUnggahan(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/1',
    }))!

    const refused = await deleteContent(db, contentId)
    expect(refused.ok).toBe(false)
    expect(refused.usedBy).toBe(1)

    await deleteUnggahan(db, uggId)
    const allowed = await deleteContent(db, contentId)
    expect(allowed.ok).toBe(true)
  })

  it('refuses deleting an Akun Sosmed still used by unggahan', async () => {
    const db = await createTestDb()
    const contentId = await seedContent(db)
    const accountId = await seedAccount(db)
    await createUnggahan(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@a/video/1',
    })
    const result = await deleteSocialAccount(db, accountId)
    expect(result.ok).toBe(false)
    expect(result.usedBy).toBe(1)
  })
})
