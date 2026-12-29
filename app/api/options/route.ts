import { listPhotoPhones } from '@/lib/mobile-flows'
import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { accounts, contentProducts, contents, productAffiliateLinks, products, teamMembers } from '@/db/schema'
import { getAccountCrossPostPrefsMap } from '@/lib/account-crosspost-prefs'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { effectiveProductLinks } from '@/lib/products'
import { getCaptionTemplate } from '@/lib/settings'
import { getAccountDeviceSlotMap } from '@/lib/workspaces/device-account-slots'

export const dynamic = 'force-dynamic'

const scopes = {
  content: '/content',
  uploaded: '/uploaded',
  products: '/brand-product',
  accounts: '/accounts',
  'auto-comment': '/auto-comment',
} as const

type OptionsScope = keyof typeof scopes

function isOptionsScope(value: string | null): value is OptionsScope {
  return value !== null && Object.hasOwn(scopes, value)
}

async function listProductOptions(db: Awaited<ReturnType<typeof getDbOrThrow>>) {
  const [rows, affiliateRows] = await Promise.all([
    db.select({ id: products.id, name: products.name, brand: products.brand, shopeeLink: products.shopeeLink, tiktokLink: products.tiktokLink }).from(products).orderBy(desc(products.createdAt)),
    db.select({ productId: productAffiliateLinks.productId, platform: productAffiliateLinks.platform, link: productAffiliateLinks.link }).from(productAffiliateLinks),
  ])
  const linksByProduct = new Map<string, Array<{ platform: 'shopee' | 'tiktok'; link: string }>>()
  for (const row of affiliateRows) {
    if (row.platform !== 'shopee' && row.platform !== 'tiktok') continue
    const links = linksByProduct.get(row.productId) ?? []
    links.push({ platform: row.platform, link: row.link })
    linksByProduct.set(row.productId, links)
  }
  return rows.map((product) => {
    const effective = effectiveProductLinks({
      directShopeeLink: product.shopeeLink,
      directTiktokLink: product.tiktokLink,
      affiliateLinks: linksByProduct.get(product.id) ?? [],
    })
    return {
      ...product,
      effectiveShopeeLink: effective.shopee,
      effectiveTiktokLink: effective.tiktok,
      // Scheduling refuses a direct catalog link, so forms must tell the two apart.
      affiliateShopeeLink: linksByProduct.get(product.id)?.find((link) => link.platform === 'shopee')?.link ?? null,
    }
  })
}

async function listActiveMembers(db: Awaited<ReturnType<typeof getDbOrThrow>>) {
  return db.select({ id: teamMembers.id, name: teamMembers.name, type: teamMembers.type, status: teamMembers.status })
    .from(teamMembers)
    .where(and(eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
    .orderBy(desc(teamMembers.createdAt))
}

/** Active Akun with a yes/no on whether Threads can go out through Buffer. */
async function listRegisterAccounts(db: Awaited<ReturnType<typeof getDbOrThrow>>) {
  const rows = await db
    .select({ id: accounts.id, username: accounts.username, groupName: accounts.groupName, platform: accounts.platform, tiktokCartStatus: accounts.tiktokCartStatus, archivedAt: accounts.archivedAt, tool: accounts.automateTool, integrationId: accounts.postnifyIntegrationId, connection: accounts.postnifyStatus })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
    .orderBy(desc(accounts.createdAt))
  return rows.map(({ tool, integrationId, connection, ...account }) => ({
    ...account,
    bufferReady: tool === 'buffer' && !!integrationId && connection === 'connected',
  }))
}

async function listAccountOptions(db: Awaited<ReturnType<typeof getDbOrThrow>>) {
  return db.select({ id: accounts.id, username: accounts.username, groupName: accounts.groupName, platform: accounts.platform, archivedAt: accounts.archivedAt })
    .from(accounts)
    .where(isNull(accounts.archivedAt))
    .orderBy(desc(accounts.createdAt))
}

/**
 * Minimal page-scoped option data for forms that must not read hidden registries.
 * Product options include links resolved live from the affiliate registry;
 * account options contain no credential, history, or payout data.
 */
export async function GET(request: Request) {
  const scope = new URL(request.url).searchParams.get('scope')
  if (!isOptionsScope(scope)) return NextResponse.json({ error: 'Scope tidak valid' }, { status: 400 })

  const gate = await requirePagePermission(scopes[scope], 'view')
  if (!gate.ok) return gate.response

  try {
    const db = await getDbOrThrow()
    if (scope === 'content') {
      const [options, accountOptions, members, deviceSlots, captionTemplate, crossPostPrefs, photoPhones] = await Promise.all([
        listProductOptions(db),
        listRegisterAccounts(db),
        listActiveMembers(db),
        getAccountDeviceSlotMap(db),
        getCaptionTemplate(db),
        getAccountCrossPostPrefsMap(db),
        listPhotoPhones(db),
      ])
      return NextResponse.json({
        options,
        accounts: accountOptions,
        members,
        deviceSlots: Object.fromEntries(deviceSlots),
        captionTemplate,
        crossPostPrefs,
        photoPhones: [...photoPhones],
      })
    }

    if (scope === 'products') {
      const [accounts, members] = await Promise.all([listAccountOptions(db), listActiveMembers(db)])
      return NextResponse.json({ accounts, members })
    }

    if (scope === 'accounts') {
      return NextResponse.json({ members: await listActiveMembers(db) })
    }

    if (scope === 'auto-comment') {
      return NextResponse.json({ picMembers: await listActiveMembers(db) })
    }

    const [contentRows, productOptions, accountOptions, picMembers, productRefs] = await Promise.all([
      db.select({ id: contents.id, contentCode: contents.contentCode, jenis: contents.jenis, title: contents.judul })
        .from(contents)
        .orderBy(desc(contents.uploadedAt)),
      listProductOptions(db),
      listAccountOptions(db),
      listActiveMembers(db),
      db.select({ contentId: contentProducts.contentId, productId: contentProducts.productId, brand: contentProducts.brand, productName: contentProducts.productName })
        .from(contentProducts)
        .orderBy(asc(contentProducts.position)),
    ])
    const productIdsByContent = new Map<string, string[]>()
    const primaryProductByContent = new Map<string, { brand: string; productName: string }>()
    for (const ref of productRefs) {
      if (ref.productId !== null) {
        const ids = productIdsByContent.get(ref.contentId) ?? []
        ids.push(ref.productId)
        productIdsByContent.set(ref.contentId, ids)
      }
      if (!primaryProductByContent.has(ref.contentId)) {
        primaryProductByContent.set(ref.contentId, { brand: ref.brand, productName: ref.productName })
      }
    }
    const contentOptions = contentRows.map((content) => ({
      ...content,
      productIds: productIdsByContent.get(content.id) ?? [],
      primaryBrand: primaryProductByContent.get(content.id)?.brand ?? null,
      primaryProductName: primaryProductByContent.get(content.id)?.productName ?? null,
    }))

    return NextResponse.json({ contents: contentOptions, products: productOptions, accounts: accountOptions, picMembers })
  } catch (error) {
    console.error('GET options failed:', error)
    return NextResponse.json({ error: 'Gagal memuat pilihan formulir' }, { status: 500 })
  }
}
