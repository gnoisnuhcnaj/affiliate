import { NextResponse } from 'next/server'
import { and, desc, eq, ilike, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import {
  accounts,
  productAffiliateLinks,
  productPhotos,
  products,
  teamMembers,
  type AffiliatePlatform,
} from '@/db/schema'
import { finalProductObjectKey } from '@/lib/media-object-key'
import { extensionFor, validatePhoto } from '@/lib/photos'
import { effectiveProductLinks, platformLinkError } from '@/lib/products'
import { memberNameMap, picDisplayName } from '@/lib/pic'
import { photoPublicUrl, r2Configured, uploadPhoto } from '@/lib/r2'
import { requireAffiliateLinkAccess, requirePagePermission } from '@/lib/api-auth-middleware'
import { sameOriginMutation } from '@/lib/auth/request-security'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const auth = await requirePagePermission('/brand-product', 'view')
    if (!auth.ok) return auth.response
    const db = await getDbOrThrow()
    const [all, linkRows] = await Promise.all([
      db.select().from(products).orderBy(desc(products.createdAt)),
      db
        .select({
          productId: productAffiliateLinks.productId,
          platform: productAffiliateLinks.platform,
          link: productAffiliateLinks.link,
        })
        .from(productAffiliateLinks),
    ])
    // Live effective links per product so consumers (e.g. caption generation)
    // never need a second request per row.
    const affiliateByProduct = new Map<string, Array<{ platform: AffiliatePlatform; link: string }>>()
    for (const row of linkRows) {
      const list = affiliateByProduct.get(row.productId) ?? []
      list.push({ platform: row.platform as AffiliatePlatform, link: row.link })
      affiliateByProduct.set(row.productId, list)
    }
    const memberNames = await memberNameMap(db)
    const enriched = all.map((p) => {
      const effective = effectiveProductLinks({
        directShopeeLink: p.shopeeLink,
        directTiktokLink: p.tiktokLink,
        affiliateLinks: affiliateByProduct.get(p.id) ?? [],
      })
      return {
        ...p,
        picName: picDisplayName(p.picMemberId, p.picName, memberNames) ?? '',
        effectiveShopeeLink: effective.shopee,
        effectiveTiktokLink: effective.tiktok,
      }
    })
    return NextResponse.json({ products: enriched })
  } catch (error) {
    console.error('GET products failed:', error)
    return NextResponse.json({ error: 'Failed to fetch products' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    // Auth check for write operation
    const auth = await requirePagePermission('/brand-product', 'edit')
    if (!auth.ok) return auth.response
    if (!sameOriginMutation(request)) {
      return NextResponse.json({ error: 'Origin ditolak' }, { status: 403 })
    }

    if (!r2Configured()) {
      return NextResponse.json(
        { error: 'Object storage belum dikonfigurasi di server (env S3_*: endpoint, access key, secret, bucket, public URL)' },
        { status: 503 },
      )
    }
    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })

    const file = form.get('photo')
    if (!(file instanceof File)) return NextResponse.json({ error: 'Foto produk wajib diunggah' }, { status: 400 })

    // Extra slides 2..N (optional, repeated field in append order). Product-ONLY
    // assets — stored in product_photos, never the Content gallery.
    const extraFiles = form.getAll('extraPhotos').filter((f): f is File => f instanceof File)

    const brand = String(form.get('brand') ?? '').trim()
    const name = String(form.get('name') ?? '').trim()
    const shopeeLink = String(form.get('shopeeLink') ?? '').trim()
    const picMemberId = String(form.get('picMemberId') ?? '').trim()
    const tiktokLink = String(form.get('tiktokLink') ?? '').trim()

    // Optional affiliate links, each paired with its owner account.
    const affiliateShopeeLink = String(form.get('affiliateShopeeLink') ?? '').trim()
    const affiliateShopeeAccountId = String(form.get('affiliateShopeeAccountId') ?? '').trim()
    const affiliateTiktokLink = String(form.get('affiliateTiktokLink') ?? '').trim()
    const affiliateTiktokAccountId = String(form.get('affiliateTiktokAccountId') ?? '').trim()
    if (requireAffiliateLinkAccess(auth).ok && (!affiliateShopeeLink || !affiliateShopeeAccountId)) {
      return NextResponse.json({ error: 'Link affiliate Shopee dan akun pemilik link wajib diisi' }, { status: 400 })
    }
    if (Boolean(affiliateShopeeLink) !== Boolean(affiliateShopeeAccountId)) {
      return NextResponse.json({ error: 'Affiliate - Link Shopee harus diisi bersama Affiliate - Akun Shopee' }, { status: 400 })
    }
    if (Boolean(affiliateTiktokLink) !== Boolean(affiliateTiktokAccountId)) {
      return NextResponse.json({ error: 'Affiliate - Link TikTok harus diisi bersama Affiliate - Akun TikTok' }, { status: 400 })
    }
    // Creating a product with affiliate links attached is still writing
    // affiliate links — so it needs the same permission as the dedicated
    // endpoint. Without this, an editor without the flag could bypass the gate
    // by setting the links at creation time instead of afterwards.
    if (affiliateShopeeLink || affiliateTiktokLink) {
      const linkAccess = requireAffiliateLinkAccess(auth)
      if (!linkAccess.ok) return linkAccess.response
    }

    if (!brand) return NextResponse.json({ error: 'Nama brand wajib diisi' }, { status: 400 })
    if (!name) return NextResponse.json({ error: 'Nama produk wajib diisi' }, { status: 400 })
    if (!shopeeLink) return NextResponse.json({ error: 'Link produk Shopee wajib diisi' }, { status: 400 })
    if (!picMemberId) return NextResponse.json({ error: 'PIC wajib dipilih' }, { status: 400 })

    // Content check, not a host allowlist: catches a link pasted into the wrong
    // platform's field while leaving any domain variant (.co.id/.id/.com)
    // acceptable. TikTok is optional, so it is only checked when filled.
    const shopeeLinkError = platformLinkError('shopee', shopeeLink)
    if (shopeeLinkError) return NextResponse.json({ error: shopeeLinkError }, { status: 400 })
    const tiktokLinkError = platformLinkError('tiktok', tiktokLink)
    if (tiktokLinkError) return NextResponse.json({ error: tiktokLinkError }, { status: 400 })
    const affiliateShopeeLinkError = platformLinkError('shopee', affiliateShopeeLink)
    if (affiliateShopeeLinkError) return NextResponse.json({ error: affiliateShopeeLinkError }, { status: 400 })
    const affiliateTiktokLinkError = platformLinkError('tiktok', affiliateTiktokLink)
    if (affiliateTiktokLinkError) return NextResponse.json({ error: affiliateTiktokLinkError }, { status: 400 })

    const validationError = validatePhoto(file.type, file.size)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })
    for (let i = 0; i < extraFiles.length; i++) {
      const error = validatePhoto(extraFiles[i].type, extraFiles[i].size)
      if (error) return NextResponse.json({ error: `Foto ke-${i + 2}: ${error}` }, { status: 400 }) // +2: cover is slide 1
    }

    const db = await getDbOrThrow()
    // PIC must resolve to a real team member; their name is snapshotted into
    // picName as the legacy fallback (same convention as contents).
    const picMember = (await db.select().from(teamMembers).where(eq(teamMembers.id, picMemberId)).limit(1))[0]
    if (!picMember) return NextResponse.json({ error: 'PIC tidak ditemukan di anggota team' }, { status: 400 })
    const picName = picMember.name

    const duplicate = (
      await db.select().from(products).where(and(ilike(products.brand, brand), ilike(products.name, name))).limit(1)
    )[0]
    if (duplicate) {
      return NextResponse.json({ error: 'Produk dengan brand dan nama yang sama sudah terdaftar' }, { status: 409 })
    }

    const buffer = new Uint8Array(await file.arrayBuffer())
    const id = nanoid()
    const filename = finalProductObjectKey(id, 1, nanoid(), extensionFor(file.type))
    // Validate link owners in the registry (ADR-0009) BEFORE uploading so a
    // bad account id cannot leave an orphaned storage object behind. Archived
    // rows are not valid owners.
    const affiliateRows: Array<{ platform: AffiliatePlatform; link: string; accountId: string }> = []
    if (affiliateShopeeLink) {
      const account = (
        await db
          .select()
          .from(accounts)
          .where(and(eq(accounts.id, affiliateShopeeAccountId), isNull(accounts.archivedAt)))
      )[0]
      if (!account || account.platform !== 'shopee') {
        return NextResponse.json({ error: 'Affiliate - Akun Shopee tidak ditemukan di Registry Akun' }, { status: 400 })
      }
      affiliateRows.push({ platform: 'shopee', link: affiliateShopeeLink, accountId: affiliateShopeeAccountId })
    }
    if (affiliateTiktokLink) {
      const account = (
        await db
          .select()
          .from(accounts)
          .where(and(eq(accounts.id, affiliateTiktokAccountId), isNull(accounts.archivedAt)))
      )[0]
      if (!account || account.platform !== 'tiktok') {
        return NextResponse.json({ error: 'Affiliate - Akun TikTok tidak ditemukan di Registry Akun' }, { status: 400 })
      }
      affiliateRows.push({ platform: 'tiktok', link: affiliateTiktokLink, accountId: affiliateTiktokAccountId })
    }

    // Upload everything before opening the transaction. If the transaction
    // fails afterwards these objects orphan — the same exposure the cover
    // already has today.
    await uploadPhoto(filename, buffer, file.type)
    const extraKeys: Array<{ filename: string; buffer: Uint8Array; type: string; position: number }> = []
    for (let i = 0; i < extraFiles.length; i++) {
      const extraFile = extraFiles[i]
      const key = {
        filename: finalProductObjectKey(id, i + 2, nanoid(), extensionFor(extraFile.type)),
        buffer: new Uint8Array(await extraFile.arrayBuffer()),
        type: extraFile.type,
        position: i + 1,
      }
      await uploadPhoto(key.filename, key.buffer, key.type)
      extraKeys.push(key)
    }
    await db.transaction(async (tx) => {
      await tx.insert(products).values({
        id,
        brand,
        name,
        photoFilename: filename,
        shopeeLink,
        tiktokLink: tiktokLink || null,
        picName,
        picMemberId: picMember.id,
      })
      if (affiliateRows.length > 0) {
        await tx.insert(productAffiliateLinks).values(
          affiliateRows.map((r) => ({ id: nanoid(), productId: id, affiliateAccountId: r.accountId, platform: r.platform, link: r.link })),
        )
      }
      if (extraKeys.length > 0) {
        await tx.insert(productPhotos).values(
          extraKeys.map((key) => ({ id: nanoid(), productId: id, filename: key.filename, position: key.position })),
        )
      }
    })
    const row = (await db.select().from(products).where(eq(products.id, id)))[0]
    return NextResponse.json({ product: { ...row, url: photoPublicUrl(filename) } }, { status: 201 })
  } catch (error) {
    console.error('POST products failed:', error)
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 })
  }
}
