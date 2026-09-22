import { detectPlatform, normalizePostUrl } from './api-unggahan'

/**
 * Shared shape for one Quick Report section: one platform, one Unggahan.
 * The component layer (popover form) owns this state; these helpers own the
 * rules. Products shown per section are the content's featured products
 * (ADR-0008) — `productCatalog` is that resolved list.
 */
export interface QuickReportSection {
  id: string
  platform: string
  socialAccountId: string
  linkUpload: string
  uploadedAt: string
  productIds: string[]
}

/** One product row the content features; ids may be null (deleted product). */
export interface QuickReportProduct {
  id: string
  brand: string
}

export type QuickReportFieldErrors = {
  platform?: string
  socialAccountId?: string
  linkUpload?: string
  uploadedAt?: string
  products?: string
}

export interface QuickReportValidation {
  valid: boolean
  /** Per-section field errors, keyed by section id. */
  sectionErrors: Record<string, QuickReportFieldErrors>
}

const SOCIAL_PLATFORMS = ['threads', 'facebook', 'instagram', 'tiktok', 'shopee'] as const

/**
 * Validate every section of one Quick Report before submission. Platform-first
 * sections: one section per platform, one account per section, accounts must
 * not repeat across sections, links must not contradict their platform
 * (unrecognized hosts pass — shorteners), and dates may only be today or
 * earlier: the future belongs to Auto Schedule.
 */
export function validateQuickReportSections(
  sections: QuickReportSection[],
  options: {
    todayIso: string
    products: QuickReportProduct[]
  },
): QuickReportValidation {
  const sectionErrors: Record<string, QuickReportFieldErrors> = {}
  const platformsSeen = new Set<string>()
  const accountsSeen = new Set<string>()

  for (const section of sections) {
    const errors: QuickReportFieldErrors = {}

    if (!(SOCIAL_PLATFORMS as readonly string[]).includes(section.platform)) {
      errors.platform = 'Pilih platform.'
    } else if (platformsSeen.has(section.platform)) {
      errors.platform = 'Platform ini sudah dipakai section lain.'
    }
    platformsSeen.add(section.platform)

    if (!section.socialAccountId.trim()) {
      errors.socialAccountId = 'Akun sosmed wajib dipilih.'
    } else if (accountsSeen.has(section.socialAccountId)) {
      errors.socialAccountId = 'Akun ini sudah dipakai section lain.'
    }
    accountsSeen.add(section.socialAccountId)

    const link = section.linkUpload.trim()
    if (!link) {
      errors.linkUpload = 'Link upload wajib diisi.'
    } else {
      // Normalize first so a bare "threads.net/..." pasted from the share
      // sheet passes; null means it isn't a usable post link at all.
      const normalized = normalizePostUrl(link)
      if (normalized === null) {
        errors.linkUpload = 'Link upload harus URL postingan yang valid.'
      } else {
        const detected = detectPlatform(normalized)
        if (detected !== null && detected !== section.platform) {
          errors.linkUpload = 'Link bukan berasal dari platform yang dipilih.'
        }
      }
    }

    // Accepts BOTH precisions: `2026-09-10T13:00` (a clock, what the form now
    // asks for) and `2026-09-10` (day only, from rows recorded before the clock
    // was required). The trailing `T...` is optional rather than mandated so an
    // edit of an older row does not force a time the operator never knew.
    const date = section.uploadedAt.trim()
    if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/.test(date) || Number.isNaN(new Date(date).getTime())) {
      errors.uploadedAt = 'Tanggal upload tidak valid.'
    } else if (date.slice(0, 10) > options.todayIso) {
      // Compared by CALENDAR DAY: a clock later today is not "the future" for
      // this rule, which is about not reporting a publication that has not
      // happened yet. Comparing the full string would reject 14:00 today.
      errors.uploadedAt = 'Tanggal masa depan bukan wilayah Quick Report — gunakan Auto Schedule.'
    }

    if (section.productIds.length === 0) {
      errors.products = 'Pilih minimal satu produk.'
    } else {
      const catalogIds = new Set(options.products.map((p) => p.id))
      if (!section.productIds.every((id) => catalogIds.has(id))) {
        errors.products = 'Ada produk yang tidak terhubung ke content ini.'
      } else if (
        section.platform === 'tiktok' &&
        new Set(section.productIds.map((id) => options.products.find((p) => p.id === id)?.brand)).size > 1
      ) {
        errors.products = 'Aturan TikTok: satu unggahan satu brand.'
      }
    }

    sectionErrors[section.id] = errors
  }

  const valid = Object.values(sectionErrors).every((errors) => Object.keys(errors).length === 0)
  return { valid, sectionErrors }
}

export type QuickReportLineResult =
  | { sectionId: string; platform: string; status: 'success' }
  | { sectionId: string; platform: string; status: 'failed'; error: string }
  | { sectionId: string; platform: string; status: 'skipped' }

/**
 * Submit every section sequentially to the existing unggahan endpoint —
 * one POST per section (one section = one Unggahan). Stops at the first
 * failure; remaining sections are reported as skipped so the caller can
 * show exactly which platform failed. The fetcher is injectable for tests.
 */
export async function submitQuickReport(
  sections: QuickReportSection[],
  options: {
    contentId: string
    picMemberId?: string
    fetcher?: typeof fetch
  },
): Promise<QuickReportLineResult[]> {
  const doFetch = options.fetcher ?? fetch
  const results: QuickReportLineResult[] = []

  for (const section of sections) {
    if (results.some((r) => r.status === 'failed')) {
      results.push({ sectionId: section.id, platform: section.platform, status: 'skipped' })
      continue
    }
    try {
      const res = await doFetch('/api/unggahan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentId: options.contentId,
          platform: section.platform,
          socialAccountId: section.socialAccountId,
          linkUpload: section.linkUpload.trim(),
          uploadedAt: section.uploadedAt,
          productIds: section.productIds,
          ...(options.picMemberId ? { picMemberId: options.picMemberId } : {}),
        }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        results.push({
          sectionId: section.id,
          platform: section.platform,
          status: 'failed',
          error: data?.error ?? 'Gagal menyimpan quick report',
        })
        continue
      }
      results.push({ sectionId: section.id, platform: section.platform, status: 'success' })
    } catch {
      results.push({
        sectionId: section.id,
        platform: section.platform,
        status: 'failed',
        error: 'Gagal menyimpan quick report',
      })
    }
  }

  return results
}
