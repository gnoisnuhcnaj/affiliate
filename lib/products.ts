import type { AffiliatePlatform } from '@/db/schema'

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
  const normalized = link.trim().toLowerCase()
  if (normalized.length === 0) return null
  const matches = PLATFORM_LINK_MARKERS[platform].some((marker) => normalized.includes(marker))
  if (matches) return null
  const expected = PLATFORM_LINK_MARKERS[platform]
    .map((m) => (m.includes('.') ? m : `"${m}"`))
    .join(' atau ')
  return `Link ${PLATFORM_LINK_LABELS[platform]} harus mengandung ${expected}.`
}
