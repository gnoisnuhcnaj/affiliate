import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { AFFILIATE_PLATFORMS, accounts, productAffiliateLinks, products } from '@/db/schema'
import { requireAffiliateLinkAccess, requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'
import { platformLinkError } from '@/lib/products'

export const dynamic = 'force-dynamic'

/** The affiliate links of one product, each with its owning registry Akun. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requirePagePermission('/brand-product', 'view')
    if (!auth.ok) return auth.response
    const { id } = await params
    const db = await getDbOrThrow()
    const rows = await db
      .select({
        platform: productAffiliateLinks.platform,
        link: productAffiliateLinks.link,
        createdAt: productAffiliateLinks.createdAt,
        accountId: accounts.id,
        accountName: accounts.username,
        accountStatus: accounts.status,
      })
      .from(productAffiliateLinks)
      .innerJoin(accounts, eq(productAffiliateLinks.affiliateAccountId, accounts.id))
      .where(eq(productAffiliateLinks.productId, id))
    return NextResponse.json({ links: rows })
  } catch (error) {
    console.error('GET affiliate-links failed:', error)
    return NextResponse.json({ error: 'Failed to fetch affiliate links' }, { status: 500 })
  }
}

/**
 * Register or replace the product's affiliate link for one platform.
 * One active link per platform (unique productId+platform): setting a new
 * link overwrites the existing row — no history (ADR-0003).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const auth = requireAffiliateLinkAccess(await requirePagePermission('/brand-product', 'edit'))
    if (!auth.ok) return auth.response

    const { id } = await params
    const body = (await request.json().catch(() => null)) as { platform?: string; link?: string; accountId?: string } | null
    const platform = body?.platform?.trim()
    const link = body?.link?.trim()
    const accountId = body?.accountId?.trim()
    if (!(AFFILIATE_PLATFORMS as readonly string[]).includes(platform ?? '')) {
      return NextResponse.json({ error: 'Platform harus shopee atau tiktok' }, { status: 400 })
    }
    if (!link) return NextResponse.json({ error: 'Link wajib diisi' }, { status: 400 })
    if (!accountId) return NextResponse.json({ error: 'Pilih akun affiliate pemilik link' }, { status: 400 })
    // `platform` is already narrowed to shopee/tiktok above, so this is a
    // content check: the link must actually belong to the program it is
    // saved under (catches a Shopee link saved as a TikTok affiliate link).
    const linkError = platformLinkError(platform as 'shopee' | 'tiktok', link)
    if (linkError) return NextResponse.json({ error: linkError }, { status: 400 })

    const db = await getDbOrThrow()
    const product = (await db.select().from(products).where(eq(products.id, id)))[0]
    if (!product) return NextResponse.json({ error: 'Produk tidak ditemukan' }, { status: 404 })
    // Archived registry rows are not valid link owners (ADR-0009).
    const account = (
      await db.select().from(accounts).where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt)))
    )[0]
    if (!account) return NextResponse.json({ error: 'Akun pemilik link tidak ditemukan di Registry Akun' }, { status: 404 })
    if (account.platform !== platform) {
      return NextResponse.json(
        { error: `Akun ini terdaftar di program ${account.platform}, bukan ${platform}` },
        { status: 400 },
      )
    }

    const existing = (
      await db
        .select()
        .from(productAffiliateLinks)
        .where(and(eq(productAffiliateLinks.productId, id), eq(productAffiliateLinks.platform, platform!)))
    )[0]
    if (existing) {
      // Replace in place — same row keeps its identity; no history.
      await db.update(productAffiliateLinks).set({ link, affiliateAccountId: accountId }).where(eq(productAffiliateLinks.id, existing.id))
    } else {
      await db.insert(productAffiliateLinks).values({ id: nanoid(), productId: id, affiliateAccountId: accountId, platform: platform!, link })
    }
    return NextResponse.json({ ok: true }, { status: 201 })
  } catch (error) {
    console.error('POST affiliate-links failed:', error)
    return NextResponse.json({ error: 'Failed to save affiliate link' }, { status: 500 })
  }
}

/** Remove the product's affiliate link for one platform (?platform=shopee|tiktok). */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }
    const auth = requireAffiliateLinkAccess(await requirePagePermission('/brand-product', 'manage'))
    if (!auth.ok) return auth.response

    const { id } = await params
    const platform = new URL(request.url).searchParams.get('platform')
    if (!(AFFILIATE_PLATFORMS as readonly string[]).includes(platform ?? '')) {
      return NextResponse.json({ error: 'Platform harus shopee atau tiktok' }, { status: 400 })
    }

    const db = await getDbOrThrow()
    await db
      .delete(productAffiliateLinks)
      .where(and(eq(productAffiliateLinks.productId, id), eq(productAffiliateLinks.platform, platform!)))
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('DELETE affiliate-link failed:', error)
    return NextResponse.json({ error: 'Failed to delete affiliate link' }, { status: 500 })
  }
}
