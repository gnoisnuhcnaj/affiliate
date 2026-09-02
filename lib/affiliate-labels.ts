import { AFFILIATE_PLATFORMS, type AffiliatePlatform } from '@/db/schema'

/**
 * Display names for the affiliate columns, shared by every screen.
 *
 * The "Affiliate - " prefix is deliberate: on the Brand Product table, a bare
 * "Link Shopee" sits one column away from "Link produk Shopee" and the two
 * read as the same thing. They are not — one is the tracked link that earns a
 * commission, the other is the catalog URL used when no affiliate link exists.
 *
 * These are LABELS, not domain terms. The glossary (CONTEXT.md) and the ADRs
 * still say "Link Affiliate" / "Akun Affiliate" — this file only decides what
 * a user reads on screen, and keeps that consistent across screens.
 */
const PLATFORM_NAMES: Record<AffiliatePlatform, string> = {
  shopee: 'Shopee',
  tiktok: 'TikTok',
}

/** Column/field label for the affiliate link itself. */
export function affiliateLinkLabel(platform: AffiliatePlatform): string {
  return `Affiliate - Link ${PLATFORM_NAMES[platform]}`
}

/** Column/field label for the Akun Affiliate that owns the link. */
export function affiliateAccountLabel(platform: AffiliatePlatform): string {
  return `Affiliate - Akun ${PLATFORM_NAMES[platform]}`
}

/** Display name for a platform held as a plain string (API rows, filters). */
export function affiliatePlatformName(platform: string): string {
  return (AFFILIATE_PLATFORMS as readonly string[]).includes(platform)
    ? PLATFORM_NAMES[platform as AffiliatePlatform]
    : platform
}
