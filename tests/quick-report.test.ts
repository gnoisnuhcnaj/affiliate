import { describe, expect, it, vi } from 'vitest'
import {
  submitQuickReport,
  validateQuickReportSections,
  type QuickReportSection,
} from '@/lib/quick-report'

const TODAY = '2026-08-29'

const PRODUCTS = [
  { id: 'serum-a', brand: 'Livou' },
  { id: 'toner-b', brand: 'Glowya' },
]

function section(partial: Partial<QuickReportSection>): QuickReportSection {
  return {
    id: 's1',
    platform: 'tiktok',
    socialAccountId: 'acc-1',
    linkUpload: 'https://www.tiktok.com/@user/video/123',
    uploadedAt: TODAY,
    productIds: ['serum-a'],
    ...partial,
  }
}

/** Empty per-section error maps stay in the result; UI reads field keys only. */
const NO_ERRORS = { s1: {} }


describe('validateQuickReportSections', () => {
  it('accepts a fully filled single section', () => {
    const result = validateQuickReportSections([section({})], { todayIso: TODAY, products: PRODUCTS })
    expect(result.valid).toBe(true)
    expect(result.sectionErrors).toEqual(NO_ERRORS)
  })

  it('accepts two sections with different platforms and different accounts (backdate allowed)', () => {
    const result = validateQuickReportSections(
      [
        section({ id: 'a', platform: 'tiktok', socialAccountId: 'acc-1' }),
        section({
          id: 'b',
          platform: 'instagram',
          socialAccountId: 'acc-2',
          linkUpload: 'https://www.instagram.com/p/Cabc123/',
          uploadedAt: '2026-08-20',
        }),
      ],
      { todayIso: TODAY, products: PRODUCTS },
    )
    expect(result.valid).toBe(true)
    expect(result.sectionErrors).toEqual({ a: {}, b: {} })
  })

  it('rejects a section whose platform is empty', () => {
    const result = validateQuickReportSections([section({ platform: '' })], { todayIso: TODAY, products: PRODUCTS })
    expect(result.valid).toBe(false)
    expect(result.sectionErrors['s1']?.platform).toBeTruthy()
  })

  it('rejects a duplicated platform — one section per platform', () => {
    const result = validateQuickReportSections(
      [section({ id: 'a' }), section({ id: 'b' })],
      { todayIso: TODAY, products: PRODUCTS },
    )
    expect(result.valid).toBe(false)
    expect(result.sectionErrors['a']?.platform).toBeUndefined()
    expect(result.sectionErrors['b']?.platform).toBeTruthy()
  })

  it('rejects an empty account and an account reused by another section', () => {
    const empty = validateQuickReportSections([section({ socialAccountId: '' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(empty.sectionErrors['s1']?.socialAccountId).toBeTruthy()

    const reused = validateQuickReportSections(
      [section({ id: 'a', socialAccountId: 'acc-1' }), section({ id: 'b', platform: 'instagram', socialAccountId: 'acc-1', linkUpload: 'https://www.instagram.com/p/Cabc123/' })],
      { todayIso: TODAY, products: PRODUCTS },
    )
    expect(reused.valid).toBe(false)
    expect(reused.sectionErrors['b']?.socialAccountId).toBeTruthy()
  })

  it('rejects an empty link and a link clearly belonging to another platform', () => {
    const empty = validateQuickReportSections([section({ linkUpload: '' })], { todayIso: TODAY, products: PRODUCTS })
    expect(empty.sectionErrors['s1']?.linkUpload).toBeTruthy()

    const mismatch = validateQuickReportSections(
      [section({ linkUpload: 'https://www.instagram.com/p/Cabc123/' })],
      { todayIso: TODAY, products: PRODUCTS },
    )
    expect(mismatch.valid).toBe(false)
    expect(mismatch.sectionErrors['s1']?.linkUpload).toBeTruthy()
  })

  it('accepts a bare link with no scheme and rejects a non-link', () => {
    const bare = validateQuickReportSections([section({ linkUpload: 'tiktok.com/@user/video/123' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(bare.sectionErrors['s1']?.linkUpload).toBeUndefined()

    const notALink = validateQuickReportSections([section({ linkUpload: 'Cabc123' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(notALink.sectionErrors['s1']?.linkUpload).toBeTruthy()
  })

  it('passes an unrecognized host (shortener) so the manual platform choice stands', () => {
    const result = validateQuickReportSections([section({ linkUpload: 'https://shp.ee/abc123' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(result.sectionErrors['s1']?.linkUpload).toBeUndefined()
  })

  it('rejects a future date with a hint toward Auto Schedule; allows backdating', () => {
    const future = validateQuickReportSections([section({ uploadedAt: '2026-08-30' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(future.valid).toBe(false)
    expect(future.sectionErrors['s1']?.uploadedAt).toMatch(/Auto Schedule/)

    const backdated = validateQuickReportSections([section({ uploadedAt: '2026-08-01' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(backdated.sectionErrors['s1']?.uploadedAt).toBeUndefined()
  })

  it('rejects an invalid date', () => {
    const result = validateQuickReportSections([section({ uploadedAt: 'bukan-tanggal' })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(result.sectionErrors['s1']?.uploadedAt).toBeTruthy()
  })

  it('rejects missing, unknown, or mixed-brand products', () => {
    const empty = validateQuickReportSections([section({ productIds: [] })], { todayIso: TODAY, products: PRODUCTS })
    expect(empty.sectionErrors['s1']?.products).toBeTruthy()

    const unknown = validateQuickReportSections([section({ productIds: ['hilang'] })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(unknown.sectionErrors['s1']?.products).toBeTruthy()

    const mixedBrand = validateQuickReportSections([section({ productIds: ['serum-a', 'toner-b'] })], {
      todayIso: TODAY,
      products: PRODUCTS,
    })
    expect(mixedBrand.sectionErrors['s1']?.products).toBeTruthy()
  })

  it('allows mixed brands on non-TikTok sections', () => {
    const result = validateQuickReportSections(
      [section({ platform: 'instagram', linkUpload: 'https://www.instagram.com/p/Cabc123/', productIds: ['serum-a', 'toner-b'] })],
      { todayIso: TODAY, products: PRODUCTS },
    )
    expect(result.valid).toBe(true)
  })
})

describe('submitQuickReport', () => {
  const okResponse = () => new Response(JSON.stringify({ id: 'u-1' }), { status: 201 })

  function fetchOk() {
    return vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      void url
      void init
      return okResponse()
    })
  }

  it('posts one request per section in order with the unggahan payload', async () => {
    const fetcher = fetchOk()
    const sections = [
      section({ id: 'a', platform: 'tiktok' }),
      section({
        id: 'b',
        platform: 'instagram',
        socialAccountId: 'acc-2',
        linkUpload: 'https://www.instagram.com/p/Cabc123/',
      }),
    ]
    const results = await submitQuickReport(sections, {
      contentId: 'content-1',
      picMemberId: 'member-9',
      fetcher: fetcher as unknown as typeof fetch,
    })
    expect(results.map((r) => r.status)).toEqual(['success', 'success'])
    expect(fetcher).toHaveBeenCalledTimes(2)
    const [firstUrl, firstInit] = fetcher.mock.calls[0]
    expect(firstUrl).toBe('/api/unggahan')
    expect(JSON.parse(String(firstInit?.body))).toEqual({
      contentId: 'content-1',
      platform: 'tiktok',
      socialAccountId: 'acc-1',
      linkUpload: 'https://www.tiktok.com/@user/video/123',
      uploadedAt: TODAY,
      productIds: ['serum-a'],
      picMemberId: 'member-9',
    })
  })

  it('omits picMemberId from the payload when empty', async () => {
    const fetcher = fetchOk()
    await submitQuickReport([section({})], { contentId: 'content-1', fetcher: fetcher as unknown as typeof fetch })
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body))
    expect(body.picMemberId).toBeUndefined()
  })

  it('stops at the first failure and marks the rest skipped', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL) => {
      const raw = typeof url === 'string' ? url : url.toString()
      if (raw === '/api/unggahan') {
        return new Response(JSON.stringify({ error: 'Akun sosmed wajib dipilih' }), { status: 400 })
      }
      throw new Error('unexpected call')
    })
    const sections = [section({ id: 'a' }), section({ id: 'b' }), section({ id: 'c' })]
    const results = await submitQuickReport(sections, {
      contentId: 'content-1',
      fetcher: fetcher as unknown as typeof fetch,
    })
    expect(results).toEqual([
      { sectionId: 'a', platform: 'tiktok', status: 'failed', error: 'Akun sosmed wajib dipilih' },
      { sectionId: 'b', platform: 'tiktok', status: 'skipped' },
      { sectionId: 'c', platform: 'tiktok', status: 'skipped' },
    ])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('reports a network failure as a failed line', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('network down')
    })
    const results = await submitQuickReport([section({})], {
      contentId: 'content-1',
      fetcher: fetcher as unknown as typeof fetch,
    })
    expect(results[0]?.status).toBe('failed')
    if (results[0]?.status !== 'failed') throw new Error('expected failed line')
    expect(results[0].error).toBeTruthy()
  })
})
