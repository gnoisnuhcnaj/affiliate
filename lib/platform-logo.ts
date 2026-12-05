/**
 * Brand logos for the platforms this app posts to.
 *
 * These are the real marks, not generic Lucide icons: an icon that merely
 * suggests "a shop" or "a share arrow" does not represent the brand, and on a
 * screen where the operator scans for a platform the brand mark is the fastest
 * thing to recognise.
 *
 * The files are static assets under `public/platform/` — not object storage,
 * because they are UI furniture rather than Content.
 */

const LOGOS: Record<string, string> = {
  tiktok: '/platform/tiktok.png',
  facebook: '/platform/facebook.png',
  shopee: '/platform/shopee.png',
  threads: '/platform/threads.png',
  instagram: '/platform/instagram.svg',
}

/**
 * The logo for a platform, or null when it has none.
 *
 * Returning null rather than a placeholder is deliberate: a caller must decide
 * what an unknown platform looks like instead of silently rendering a wrong or
 * misleading mark.
 */
export function platformLogo(platform: string | null | undefined): string | null {
  if (!platform) return null
  return LOGOS[platform.toLowerCase()] ?? null
}

/** True when this platform has a brand logo. */
export function hasPlatformLogo(platform: string | null | undefined): boolean {
  return platformLogo(platform) !== null
}

/**
 * Marks drawn in near-black on transparency, so they disappear on the dark
 * theme. They are monochrome, which is why inverting is safe: the result is the
 * white-on-dark variant brands publish for dark backgrounds.
 *
 * The colourful marks (Facebook, Shopee) are deliberately absent — inverting
 * those would counterfeit the brand colours instead of adapting them.
 */
const DARK_MONOCHROME = new Set(['tiktok', 'threads'])

/** True when the logo must be inverted on the dark theme to stay visible. */
export function logoInvertsOnDark(platform: string | null | undefined): boolean {
  if (!platform) return false
  return DARK_MONOCHROME.has(platform.toLowerCase())
}
