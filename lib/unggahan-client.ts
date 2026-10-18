/** Client-safe post URL helpers; no database or registry services. */
export function normalizePostUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > 2048) return null
  let url: URL
  try { url = new URL(trimmed); if (!/^https?:$/.test(url.protocol)) return null }
  catch { try { url = new URL(`https://${trimmed}`) } catch { return null } }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null
  return url.toString()
}
export function detectPlatform(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim())
    if (!/^https?:$/.test(url.protocol)) return null
    const host = url.hostname.toLowerCase()
    const domains: Record<string, string[]> = { threads: ['threads.net', 'threads.com'], facebook: ['facebook.com', 'fb.watch', 'fb.com'], instagram: ['instagram.com'], tiktok: ['tiktok.com', 'tiktokv.com'], shopee: ['shopee.co.id', 'shopee.id'] }
    return Object.entries(domains).find(([, values]) => values.some((base) => host === base || host.endsWith(`.${base}`)))?.[0] ?? null
  } catch { return null }
}
const RESERVED_SEGMENTS = new Set(['p', 'reel', 'reels', 'tv', 'explore', 'stories', 'accounts', 'watch', 'share', 'shares', 'groups', 'events', 'marketplace', 'gaming', 'people', 'pages', 'profile.php', 'permalink', 'photo', 'video', 'live', 'hashtag', 'search', 'login'])
export function suggestSocialAccountHandle(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim())
    if (!detectPlatform(rawUrl)) return null
    const segment = url.pathname.split('/').filter(Boolean)[0]
    if (!segment) return null
    if (segment.startsWith('@')) return segment.toLowerCase()
    if (!['instagram.com', 'facebook.com', 'fb.com'].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return null
    if (!/^[a-z0-9._-]{2,50}$/i.test(segment) || !/\D/.test(segment) || RESERVED_SEGMENTS.has(segment.toLowerCase())) return null
    return `@${segment.toLowerCase()}`
  } catch { return null }
}
export function selectableProductIds(products: Array<{ id: string; brand: string }>, platform: string, selectedIds: string[]): Set<string> {
  const brand = platform === 'tiktok' && selectedIds.length ? products.find((product) => product.id === selectedIds[0])?.brand : undefined
  return new Set(products.filter((product) => !brand || product.brand === brand).map((product) => product.id))
}
