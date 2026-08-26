import type { photoProducts, products } from '@/db/schema'

export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024 // 10MB

/** Shared label map for library item jenis — single source for dialogs + tables. */
export const JENIS_LABELS: Record<string, string> = {
  single_photo: 'Single Photo',
  carousel: 'Carousel',
  reel: 'Reel',
}

/**
 * Display name of a library item: judul first, then "brand · product",
 * else a placeholder. Shared by the /content grid and the Unggahan picker —
 * judul can duplicate, so consumers must key by id, never by label.
 */
export function libraryItemLabel(
  item:
    | {
        judul?: string | null
        /** Legacy flat snapshot (pre-ADR-0008 callers); ignored when products[] is present. */
        brand?: string | null
        productName?: string | null
        /** Featured products of the item (ADR-0008) — [0] is the primary. */
        products?: Array<{ brand?: string | null; productName?: string | null }>
      }
    | undefined,
): string {
  if (!item) return '(foto terhapus)'
  const judul = item.judul?.trim()
  if (judul) return judul
  const primary = item.products?.[0]
  const parts = [primary?.brand ?? item.brand, primary?.productName ?? item.productName]
    .map((s) => s?.trim() ?? '')
    .filter((s) => s.length > 0)
  return parts.length > 0 ? parts.join(' · ') : '(tanpa nama)'
}

const EXT_BY_TYPE: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/** File extension for an image content type (bin fallback). */
export function extensionFor(contentType: string): string {
  return EXT_BY_TYPE[contentType] ?? 'bin'
}

/** Returns an Indonesian error message, or null when the photo is valid. */
export function validatePhoto(contentType: string, sizeBytes: number): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(contentType)) {
    return 'Format foto harus JPG, PNG, atau WebP'
  }
  if (sizeBytes > MAX_PHOTO_BYTES) {
    return 'Ukuran foto maksimal 10MB'
  }
  return null
}

/** Reject anything that is not a plain filename (path traversal protection). */
export function safePhotoFilename(filename: string): boolean {
  return filename.length > 0 && !filename.includes('/') && !filename.includes('\\') && filename !== '..' && filename !== '.'
}

/**
 * Human-readable download filename from a photo's label, keeping the storage
 * file's extension: "Livou-Yellow-Dress.jpg". Falls back to the raw storage
 * filename (a nanoid) when no usable label remains.
 */
export function downloadPhotoFilename(filename: string, label: { brand?: string; name?: string } | null): string {
  const dot = filename.lastIndexOf('.')
  const extension = dot > 0 ? filename.slice(dot + 1) : 'jpg'
  const base = [label?.brand, label?.name]
    .map((part) => part?.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join('-')
  return base ? `${base}.${extension}` : filename
}

/**
 * Snapshot values ONE photo_products row captures when content features a
 * product (ADR-0008): identity + catalog links frozen at link time. The
 * affiliateLink mirror keeps the legacy helper contract intact.
 */
export function productLinkRow(
  product: typeof products.$inferSelect,
  position: number,
): Omit<typeof photoProducts.$inferInsert, 'id' | 'photoId' | 'createdAt'> {
  return {
    productId: product.id,
    position,
    productName: product.name,
    brand: product.brand,
    shopeeLink: product.shopeeLink,
    tiktokLink: product.tiktokLink,
    affiliateLink: product.shopeeLink,
  }
}

/** Default comment seeded from the featured products' catalog links (team completes the text). */
export function defaultComment(rows: Array<{ shopeeLink: string; tiktokLink?: string | null }>): string {
  return rows.flatMap((r) => [r.shopeeLink, r.tiktokLink].filter(Boolean)).join('\n')
}
