import { afterEach, describe, expect, it, vi } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { contents, products, teamMembers } from '@/db/schema'
import {
  createContent,
  deleteContent,
  listContents,
  updateContent,
  validateContent,
  validatePicIsStaff,
} from '@/lib/api-contents'
import { deleteTeamMember } from '@/lib/api-team'
import { presignVideoParts } from '@/lib/r2'
import {
  MAX_VIDEO_BYTES,
  PART_SIZE_BYTES,
  planParts,
  safeVideoKey,
  validateVideoDeclaration,
} from '@/lib/video-upload'

async function seedStaff(db: Awaited<ReturnType<typeof createTestDb>>, name = 'Rina') {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name, type: 'staff' })
  return id
}

async function seedAgent(db: Awaited<ReturnType<typeof createTestDb>>) {
  const id = nanoid()
  await db.insert(teamMembers).values({ id, name: 'Hermes', type: 'agent' })
  return id
}

async function seedProduct(db: Awaited<ReturnType<typeof createTestDb>>, name: string) {
  const id = nanoid()
  await db.insert(products).values({
    id,
    brand: 'Livou',
    name,
    photoFilename: `${name}.jpg`,
    shopeeLink: 'https://shopee.co.id/x',
    picName: 'p',
  })
  return id
}

describe('validateContent', () => {
  it('requires a name', () => {
    expect(validateContent({ name: '', type: 'single_photo', photoFilename: 'a.jpg', picId: 'p' })).toBe(
      'Nama wajib diisi',
    )
  })

  it('requires a known type', () => {
    expect(validateContent({ name: 'X', type: 'story', picId: 'p' })).toBe('Jenis harus single_photo, carousel, atau reel')
  })

  it('single_photo requires exactly its cover photo', () => {
    expect(validateContent({ name: 'X', type: 'single_photo', picId: 'p' })).toBe('Single photo wajib punya 1 foto')
  })

  it('carousel requires at least one slide', () => {
    expect(validateContent({ name: 'X', type: 'carousel', slides: [], picId: 'p' })).toBe(
      'Carousel wajib punya minimal 1 slide',
    )
    expect(
      validateContent({ name: 'X', type: 'carousel', slides: ['a.jpg', 'b.jpg'], picId: 'p' }),
    ).toBeNull()
  })

  it('reel requires a video, photo types must not carry one', () => {
    expect(validateContent({ name: 'X', type: 'reel', picId: 'p' })).toBe('Reel wajib punya file video')
    expect(validateContent({ name: 'X', type: 'reel', videoFilename: 'v.mp4', picId: 'p' })).toBeNull()
    expect(
      validateContent({ name: 'X', type: 'single_photo', photoFilename: 'a.jpg', videoFilename: 'v.mp4', picId: 'p' }),
    ).toBe('Hanya reel yang boleh membawa video')
    expect(
      validateContent({ name: 'X', type: 'carousel', slides: ['a.jpg'], videoFilename: 'v.mp4', picId: 'p' }),
    ).toBe('Hanya reel yang boleh membawa video')
  })

  it('accepts a valid single_photo', () => {
    expect(validateContent({ name: 'Poster Promo', type: 'single_photo', photoFilename: 'a.jpg', picId: 'p' })).toBeNull()
  })
})

describe('validatePicIsStaff', () => {
  it('rejects unknown and agent pics; accepts active staff', async () => {
    const db = await createTestDb()
    expect(await validatePicIsStaff(db, 'no-such-member')).toBe('PIC tidak ditemukan di Tim')
    const agentId = await seedAgent(db)
    expect(await validatePicIsStaff(db, agentId)).toBe('PIC harus anggota tim bertipe staff')
    const staffId = await seedStaff(db)
    expect(await validatePicIsStaff(db, staffId)).toBeNull()
  })
})

describe('createContent', () => {
  it('creates a single photo with products and records createdAt as the editing-done date', async () => {
    const db = await createTestDb()
    const picId = await seedStaff(db)
    const p1 = await seedProduct(db, 'Serum A')
    const p2 = await seedProduct(db, 'Serum B')

    const id = await createContent(db, {
      name: 'Poster Gajian',
      type: 'single_photo',
      photoFilename: 'poster.jpg',
      productIds: [p1, p2],
      picId,
      gdriveLink: 'https://drive.google.com/file/d/raw',
    })
    expect(id).toBeTruthy()

    const view = (await listContents(db)).find((c) => c.id === id)
    expect(view?.name).toBe('Poster Gajian')
    expect(view?.photoFilename).toBe('poster.jpg')
    expect(view?.productIds.sort()).toEqual([p1, p2].sort())
    expect(view?.picName).toBe('Rina')
    expect(view?.createdAt).toBeTruthy() // auto-recorded
    expect(view?.gdriveLink).toContain('drive.google.com')
  })

  it('stores carousel slides ordered from position 1', async () => {
    const db = await createTestDb()
    const picId = await seedStaff(db)
    const id = await createContent(db, {
      name: 'Katalog Mei',
      type: 'carousel',
      slides: ['satu.jpg', 'dua.jpg', 'tiga.jpg'],
      productIds: [],
      picId,
    })
    const view = (await listContents(db)).find((c) => c.id === id)
    expect(view?.slideFilenames).toEqual(['satu.jpg', 'dua.jpg', 'tiga.jpg'])
  })

  it('rejects a pic that is not active staff', async () => {
    const db = await createTestDb()
    const agentId = await seedAgent(db)
    const rejected = await createContent(db, {
      name: 'X',
      type: 'single_photo',
      photoFilename: 'a.jpg',
      productIds: [],
      picId: agentId,
    })
    expect(rejected).toBeNull()
  })
})

describe('updateContent', () => {
  it('renames, swaps pic, replaces media sets and product links', async () => {
    const db = await createTestDb()
    const picA = await seedStaff(db, 'Rina')
    const picB = await seedStaff(db, 'Sari')
    const p1 = await seedProduct(db, 'Serum A')
    const p2 = await seedProduct(db, 'Serum B')
    const id = (await createContent(db, {
      name: 'Draft',
      type: 'carousel',
      slides: ['lama-1.jpg'],
      productIds: [p1],
      picId: picA,
    }))!

    await updateContent(db, id, {
      name: 'Final Katalog',
      slides: ['baru-1.jpg', 'baru-2.jpg'],
      productIds: [p2],
      picId: picB,
      notes: 'approved',
    })

    const view = (await listContents(db)).find((c) => c.id === id)
    expect(view?.name).toBe('Final Katalog')
    expect(view?.slideFilenames).toEqual(['baru-1.jpg', 'baru-2.jpg'])
    expect(view?.productIds).toEqual([p2])
    expect(view?.picName).toBe('Sari')
    expect(view?.notes).toBe('approved')
    // old slide row count must not linger after replace
    expect(view?.slideFilenames).not.toContain('lama-1.jpg')
  })

  it('keeps untouched fields when only some are provided', async () => {
    const db = await createTestDb()
    const picId = await seedStaff(db)
    const id = (await createContent(db, {
      name: 'Poster',
      type: 'single_photo',
      photoFilename: 'keep.jpg',
      productIds: [],
      picId,
      gdriveLink: 'https://drive.google.com/d/xyz',
    }))!
    await updateContent(db, id, { name: 'Poster Baru' })
    const view = (await listContents(db)).find((c) => c.id === id)
    expect(view?.photoFilename).toBe('keep.jpg')
    expect(view?.gdriveLink).toBe('https://drive.google.com/d/xyz')
  })

  it('returns dropped media keys so the caller can clean the bucket', async () => {
    const db = await createTestDb()
    const picId = await seedStaff(db)
    const id = (await createContent(db, {
      name: 'Reel Promo',
      type: 'reel',
      videoFilename: 'lama.mp4',
      slides: ['slide-lama.jpg'],
      productIds: [],
      picId,
    }))!

    const removed = await updateContent(db, id, { videoFilename: 'baru.mp4', slides: [] })
    expect(removed.sort()).toEqual(['lama.mp4', 'slide-lama.jpg'])

    // untouched media is never reported removed
    const untouched = await updateContent(db, id, { notes: 'ok' })
    expect(untouched).toEqual([])
  })
})

describe('deleteContent', () => {
  it('removes the content together with its slides and product links', async () => {
    const db = await createTestDb()
    const picId = await seedStaff(db)
    const p1 = await seedProduct(db, 'Serum A')
    const id = (await createContent(db, {
      name: 'Katalog',
      type: 'carousel',
      slides: ['a.jpg', 'b.jpg'],
      productIds: [p1],
      picId,
    }))!

    const result = await deleteContent(db, id)
    expect(result.ok).toBe(true)
    expect(result.storageKeys.sort()).toEqual(['a.jpg', 'b.jpg']) // caller cleans these from storage
    expect(await listContents(db)).toHaveLength(0)
  })
})

describe('deleteTeamMember guard (referenced as PIC)', () => {
  it('refuses deleting a team member still used as Content PIC', async () => {
    const db = await createTestDb()
    const picId = (await seedStaff(db))!
    await createContent(db, {
      name: 'Poster',
      type: 'single_photo',
      photoFilename: 'a.jpg',
      productIds: [],
      picId,
    })
    const result = await deleteTeamMember(db, picId)
    expect(result.ok).toBe(false)
    expect(result.usedBy).toBe(1)
  })
})

describe('listContents ordering', () => {
  it('lists newest first', async () => {
    const db = await createTestDb()
    const picId = await seedStaff(db)
    await createContent(db, { name: 'Lama', type: 'single_photo', photoFilename: '1.jpg', productIds: [], picId })
    await createContent(db, { name: 'Baru', type: 'single_photo', photoFilename: '2.jpg', productIds: [], picId })
    const names = (await listContents(db)).map((c) => c.name)
    expect(names.indexOf('Baru')).toBeLessThan(names.indexOf('Lama'))
    void contents
  })
})

describe('video upload helpers (ticket 04)', () => {
  it('validates declared video type and size', () => {
    expect(validateVideoDeclaration('video/x-matroska', 100)).toBe('Format video harus MP4, WebM, atau MOV')
    expect(validateVideoDeclaration('video/mp4', 0)).toBe('File video kosong')
    expect(validateVideoDeclaration('video/mp4', MAX_VIDEO_BYTES + 1)).toBe('Ukuran video maksimal 500MB')
    expect(validateVideoDeclaration('video/quicktime', 1024)).toBeNull()
  })

  it('plans multipart slices covering the whole file exactly once', () => {
    // smaller than one part → single part
    expect(planParts(1024)).toEqual([{ partNumber: 1, start: 0, end: 1024 }])
    // exactly one part size
    expect(planParts(PART_SIZE_BYTES)).toEqual([{ partNumber: 1, start: 0, end: PART_SIZE_BYTES }])
    // 20MB with 8MB parts → 8 + 8 + 4
    const twenty = planParts(20 * 1024 * 1024)
    expect(twenty.map((p) => p.partNumber)).toEqual([1, 2, 3])
    expect(twenty[2]).toEqual({ partNumber: 3, start: 16 * 1024 * 1024, end: 20 * 1024 * 1024 })
    // adjacent, no gaps or overlaps
    for (let i = 1; i < twenty.length; i++) expect(twenty[i].start).toBe(twenty[i - 1].end)
    expect(planParts(0)).toEqual([])
  })

  it('guards storage keys for completed videos', () => {
    expect(safeVideoKey('abc123.mp4')).toBe(true)
    expect(safeVideoKey('abc.webm')).toBe(true)
    expect(safeVideoKey('../etc/passwd.mp4')).toBe(false)
    expect(safeVideoKey('a/b.mp4')).toBe(false)
    expect(safeVideoKey('abc.jpg')).toBe(false)
    expect(safeVideoKey('abc')).toBe(false)
  })

  it('composes presigned part PUT URLs against the configured bucket (offline SigV4)', async () => {
    // Dummy values — SigV4 signing is computed offline, no network, no real credentials.
    vi.stubEnv('S3_ENDPOINT', 'https://test-account.r2.cloudflarestorage.com')
    vi.stubEnv('S3_ACCESS_KEY', 'test-key')
    vi.stubEnv('S3_SECRET_KEY', 'test-secret-value-dummy')
    vi.stubEnv('S3_BUCKET', 'affiliate-product')
    vi.stubEnv('S3_PUBLIC_URL', 'https://example.com/storage')

    const urls = await presignVideoParts('vid123.mp4', 'upload-9', [1, 2])
    expect(urls).toHaveLength(2)
    for (const url of urls) {
      const parsed = new URL(url)
      // SDK may pick virtual-hosted or path style — both must hit the R2 endpoint
      expect(parsed.hostname.endsWith('.r2.cloudflarestorage.com')).toBe(true)
      expect(parsed.pathname).toContain('vid123.mp4')
      expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256')
      expect(parsed.searchParams.get('uploadId')).toBe('upload-9')
      expect(parsed.searchParams.has('partNumber')).toBe(true)
      expect(parsed.searchParams.has('X-Amz-Signature')).toBe(true)
    }
    // each part number is distinct in its URL
    expect(urls[0]).not.toBe(urls[1])
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })
})
