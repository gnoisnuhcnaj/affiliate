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
