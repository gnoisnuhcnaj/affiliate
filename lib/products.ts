import type { AffiliatePlatform } from '@/db/schema'
import { requireSafeLink } from './link-validation'

/** A registered affiliate link for a product on one platform. */
export interface ProductAffiliateLink {
  platform: AffiliatePlatform
  link: string
}

interface EffectiveLinksInput {
  /** Direct catalog links (no affiliate tracking) stored on the product. */
  directShopeeLink: string | null
  directTiktokLink: string | null
  affiliateLinks: ProductAffiliateLink[]
}

/**
 * The links a product posts with, resolved live from its current state:
 * per platform the registered affiliate link wins, else the direct catalog
 * link. Null when neither exists for that platform.
 */
export function effectiveProductLinks(input: EffectiveLinksInput): { shopee: string | null; tiktok: string | null } {
  const byPlatform = new Map(input.affiliateLinks.map((l) => [l.platform, l.link]))
  return {
    shopee: byPlatform.get('shopee') ?? input.directShopeeLink,
    tiktok: byPlatform.get('tiktok') ?? input.directTiktokLink,
  }
}

/** One selected product's caption inputs — links already resolved live. */
export interface CaptionProductInput {
  name: string
  brand: string
  shopeeLink: string | null
  tiktokLink: string | null
}

export interface GeneratedCaption {
  text: string
  /** Products skipped because they carry no link on either platform. */
  missingLinkProducts: string[]
}

/**
 * Hardcoded minimal caption template: a brand header, then one bullet per
 * product with its live Shopee/TikTok links (`Nama — Shopee {link} |
 * TikTok {link}`). A missing platform side is dropped; a product with neither
 * link is skipped and reported so the UI can warn. Same input → same output.
 */
export function generateUnggahanCaption(products: CaptionProductInput[]): GeneratedCaption {
  if (products.length === 0) return { text: '', missingLinkProducts: [] }

  const missingLinkProducts: string[] = []
  const bullets: string[] = []
  for (const p of products) {
    const parts: string[] = []
    if (p.shopeeLink?.trim()) parts.push(`Shopee ${p.shopeeLink.trim()}`)
    if (p.tiktokLink?.trim()) parts.push(`TikTok ${p.tiktokLink.trim()}`)
    if (parts.length === 0) {
      missingLinkProducts.push(p.name)
      continue
    }
    bullets.push(`• ${p.name} — ${parts.join(' | ')}`)
  }

  const brands = [...new Set(products.map((p) => p.brand).filter((b) => b.trim()))]
  const header = brands.length > 0 ? `✨ ${brands.join(' x ')} ready!` : '✨ Ready!'
  const text = bullets.length > 0 ? [header, bullets.join('\n')].join('\n\n') : header
  return { text, missingLinkProducts }
}

/**
 * Accepted spellings per platform. The check is a plain substring match, not a
 * host allowlist, so any domain variant works (.co.id, .id, .com, or a country
 * domain we have never seen) — the point is only to catch a link pasted into
 * the wrong field.
 *
 * Tokopedia is accepted for TikTok because TikTok Shop links on Tokopedia
 * domains are the same program (agreed 2026-08-31).
 */
const PLATFORM_LINK_MARKERS: Record<'shopee' | 'tiktok', string[]> = {
  // `shp.ee` is Shopee's shortener — it carries no readable marker, so it is
  // checked separately rather than being rejected as "not a Shopee link".
  shopee: ['shopee', 'shp.ee'],
  tiktok: ['tiktok', 'tokopedia'],
}

const PLATFORM_LINK_LABELS: Record<'shopee' | 'tiktok', string> = {
  shopee: 'Shopee',
  tiktok: 'TikTok',
}

/**
 * Error message when a link does not look like it belongs to its platform, or
 * null when it is acceptable. Empty input is NOT this function's concern —
 * required/optional is decided by the caller.
 */
export function platformLinkError(platform: 'shopee' | 'tiktok', link: string): string | null {
  const trimmed = link.trim()
  if (trimmed.length === 0) return null
  // Enforce safe http(s) scheme + valid dotted host before substring matching so
  // javascript:, data:, or other non-HTTP schemes cannot slip through with a marker.
  const safeError = requireSafeLink(trimmed)
  if (safeError) return safeError
  const normalized = trimmed.toLowerCase()
  const matches = PLATFORM_LINK_MARKERS[platform].some((marker) => normalized.includes(marker))
  if (matches) return null
  const expected = PLATFORM_LINK_MARKERS[platform]
    .map((m) => (m.includes('.') ? m : `"${m}"`))
    .join(' atau ')
  return `Link ${PLATFORM_LINK_LABELS[platform]} harus mengandung ${expected}.`
}

export type AffiliateLinkKind = 'missing' | 'affiliate' | 'catalog_warning'

const SHOPEE_AFFILIATE_PARAM_KEYS = ['mmp_pid', 'af_siteid', 'utm_source', 'smtt', 'uls_trackid', 'affiliate_id']
const TIKTOK_AFFILIATE_PARAM_KEYS = ['affiliate', 'chain_key', 'share_item_id', 'og_info']

/**
 * Distinguishes official affiliate tracking links (`s.shopee.co.id`, `shp.ee`,
 * `vt.tokopedia.com`, `vt.tiktok.com`, or links with affiliate query params)
 * from plain direct catalog URLs (`shopee.co.id/...-i.123.456`).
 * Non-blocking: used for warning badges so operators spot temporary catalog
 * links before auto-posting without preventing saves.
 */
export function classifyAffiliateLink(
  platform: 'shopee' | 'tiktok',
  rawLink: string | null | undefined,
): AffiliateLinkKind {
  const trimmed = rawLink?.trim() ?? ''
  if (!trimmed) return 'missing'

  let parsed: URL | null = null
  try {
    parsed = new URL(trimmed)
  } catch {
    try {
      parsed = new URL(`https://${trimmed}`)
    } catch {
      return 'catalog_warning'
    }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'catalog_warning'
  }

  const host = parsed.hostname.toLowerCase()
  const queryKeys = [...parsed.searchParams.keys()].map((k) => k.toLowerCase())

  if (platform === 'shopee') {
    if (
      /^s\.shopee\./.test(host) ||
      host === 'shope.ee' ||
      host.endsWith('.shope.ee') ||
      host === 'shp.ee' ||
      host.endsWith('.shp.ee')
    ) {
      return 'affiliate'
    }
    if (queryKeys.some((key) => SHOPEE_AFFILIATE_PARAM_KEYS.includes(key) || key.includes('affil'))) {
      return 'affiliate'
    }
    return 'catalog_warning'
  }

  if (
    host === 'vt.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tokopedia.com' ||
    host === 'shop-id.tokopedia.com'
  ) {
    return 'affiliate'
  }
  if (queryKeys.some((key) => TIKTOK_AFFILIATE_PARAM_KEYS.includes(key) || key.includes('affil'))) {
    return 'affiliate'
  }
  return 'catalog_warning'
}

export function affiliateLinkWarningMessage(
  platform: 'shopee' | 'tiktok',
  rawLink: string | null | undefined,
): string | null {
  if (classifyAffiliateLink(platform, rawLink) !== 'catalog_warning') return null
  if (platform === 'shopee') {
    return 'Link tampak seperti link katalog Shopee biasa (bukan link affiliate s.shopee.co.id / shp.ee) — pastikan diganti agar komisi tercatat.'
  }
  return 'Link tampak seperti link katalog biasa (bukan link affiliate vt.tokopedia.com / vt.tiktok.com) — pastikan diganti agar komisi tercatat.'
}
