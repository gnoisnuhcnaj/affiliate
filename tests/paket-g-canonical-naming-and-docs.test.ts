import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, contentProducts, contents, products } from '@/db/schema'
import { UPLOADED_API } from '@/lib/api-paths'
import {
  createUploaded,
  deleteUploaded,
  listUploaded,
  updateUploaded,
  UploadedDuplicateError,
  validateUploaded,
} from '@/lib/api-uploaded'
import { listUnggahans } from '@/lib/api-unggahan'
import { listSnapshots, queueRefresh, updateCommerceMetrics } from '@/lib/api-uploaded-metrics'
import { detectPlatform, normalizePostUrl } from '@/lib/uploaded-client'

const root = fileURLToPath(new URL('..', import.meta.url))
const readRepoFile = (relativePath: string) => readFileSync(path.join(root, relativePath), 'utf8')

describe('Paket G: canonical /uploaded and /content naming + documentation hygiene', () => {
  it('keeps every /api/unggahan route in exact HTTP-verb and segment-config parity with /api/uploaded', () => {
    const routePaths = [
      { route: 'route.ts', methods: ['GET', 'POST'] },
      { route: '[id]/route.ts', methods: ['PATCH', 'DELETE'] },
      { route: 'refresh/route.ts', methods: ['POST'] },
      { route: '[id]/refresh/route.ts', methods: ['POST'] },
      { route: '[id]/commerce/route.ts', methods: ['POST'] },
      { route: '[id]/metrics-history/route.ts', methods: ['GET'] },
    ] as const

    expect(UPLOADED_API).toBe('/api/uploaded')

    for (const { route, methods } of routePaths) {
      const canonical = readRepoFile(`app/api/uploaded/${route}`)
      const legacy = readRepoFile(`app/api/unggahan/${route}`)
      expect(canonical, `canonical ${route}`).toContain("export const dynamic = 'force-dynamic'")
      expect(legacy, `legacy ${route}`).toContain("export const dynamic = 'force-dynamic'")
      expect(legacy, `legacy ${route}`).toContain(`@/app/api/uploaded/${route.replace(/\.ts$/, '')}`)

      for (const method of methods) {
        expect(canonical, `canonical ${route} ${method}`).toMatch(new RegExp(`export (?:async )?function ${method}\\(`))
        expect(legacy, `legacy ${route} ${method}`).toMatch(new RegExp(`export \\{[^}]*\\b${method}\\b[^}]*\\} from`))
      }
    }

    // Canonical GET returns both `uploaded` and legacy `unggahan` keys so neither caller breaks.
    expect(readRepoFile('app/api/uploaded/route.ts')).toContain('NextResponse.json({ uploaded: items, unggahan: items })')
  })

  it('executes canonical lib/api-uploaded and lib/api-uploaded-metrics with full parity against lib/api-unggahan', async () => {
    const db = await createTestDb()
    const contentId = nanoid()
    const productId = nanoid()
    const accountId = nanoid()

    await db.insert(products).values({
      id: productId,
      brand: 'Livou',
      name: 'Serum Glow',
      shopeeLink: 'https://shopee.co.id/serum-glow',
      picName: 'Admin',
      photoFilename: 'serum-glow.jpg',
    })
    await db.insert(contents).values({
      id: contentId,
      filename: `content-${contentId}.mp4`,
      jenis: 'reel',
    })
    await db.insert(contentProducts).values({
      id: nanoid(),
      contentId,
      productId,
      productName: 'Serum Glow',
      brand: 'Livou',
      shopeeLink: 'https://shopee.co.id/serum-glow',
      tiktokLink: null,
      affiliateLink: 'https://shopee.co.id/serum-glow',
    })
    await db.insert(accounts).values({
      id: accountId,
      username: '@livoucanonical',
      platform: 'tiktok',
    })

    expect(normalizePostUrl('tiktok.com/@livoucanonical/video/123456')).toBe(
      'https://tiktok.com/@livoucanonical/video/123456',
    )
    expect(detectPlatform('https://www.tiktok.com/@livoucanonical/video/123456')).toBe('tiktok')
    expect(validateUploaded({ productIds: [] })).toBeTruthy()

    const uploadedId = await createUploaded(db, {
      contentId,
      platform: 'tiktok',
      socialAccountId: accountId,
      linkUpload: 'https://www.tiktok.com/@livoucanonical/video/123456',
      uploadedAt: '2026-12-05T10:00',
      productIds: [productId],
    })

    await expect(
      createUploaded(db, {
        contentId,
        platform: 'tiktok',
        socialAccountId: accountId,
        linkUpload: 'https://www.tiktok.com/@livoucanonical/video/999999',
        uploadedAt: '2026-12-05T11:00',
        productIds: [productId],
      }),
    ).rejects.toBeInstanceOf(UploadedDuplicateError)

    await updateUploaded(db, uploadedId, { caption: 'Caption canonical' })
    const canonicalRows = await listUploaded(db)
    const legacyRows = await listUnggahans(db)
    expect(canonicalRows).toEqual(legacyRows)
    expect(canonicalRows[0]?.caption).toBe('Caption canonical')

    await queueRefresh(db, [uploadedId])
    const commerce = await updateCommerceMetrics(db, uploadedId, { sales: 5, revenue: 250000 })
    expect(commerce).not.toBeNull()
    const snapshots = await listSnapshots(db, uploadedId)
    expect(snapshots.length).toBe(1)
    expect(snapshots[0]?.metrics.sales).toBe(5)

    await deleteUploaded(db, uploadedId)
    expect(await listUploaded(db)).toHaveLength(0)
  })

  it('wires canonical UI symbols on /uploaded and /content while keeping compatibility shims intact', () => {
    const uploadedPage = readRepoFile('app/(app)/uploaded/page.tsx')
    expect(uploadedPage).toContain("import { UploadedPanel } from '@/components/uploaded-panel'")
    expect(uploadedPage).toContain('<UploadedPanel')

    expect(readRepoFile('components/uploaded-panel.tsx')).toContain('export function UploadedPanel(')
    expect(readRepoFile('components/uploaded-panel.tsx')).toContain('UPLOADED_API')
    expect(readRepoFile('components/uploaded-form-dialog.tsx')).toContain('export function UploadedFormDialog(')
    expect(readRepoFile('components/unggahan-panel.tsx')).toContain("from './uploaded-panel'")
    expect(readRepoFile('components/new-unggahan-dialog.tsx')).toContain("from './uploaded-form-dialog'")

    const workspace = readRepoFile('components/workspace.tsx')
    expect(workspace).toContain("import type { ContentForCarousel } from './content-carousel-modal'")
    expect(workspace).toContain('<WorkspaceContent')
    expect(workspace).toContain('content={selectedContent}')
    expect(workspace).toContain('<ContentEditPanel')

    expect(readRepoFile('components/content-edit-panel.tsx')).toContain('export interface ContentEditItem')
    expect(readRepoFile('components/content-carousel-modal.tsx')).toContain('ProductForCarousel as ContentForCarousel')
    expect(readRepoFile('components/product-gallery.tsx')).toContain('export function ProductGallery(')
    expect(readRepoFile('components/product-carousel-modal.tsx')).toContain('export function ProductCarouselModal(')
  })

  it('keeps CONTEXT.md up to date and indexes every ADR in docs/adr/README.md with zero dead links', () => {
    const glossary = readRepoFile('CONTEXT.md')
    expect(glossary).toContain('Kesiapan Keranjang TikTok')
    expect(glossary).toContain('Antrean Pasang Keranjang TikTok')
    expect(glossary).toContain('Blok Sesi Akun 1 Jam')
    expect(glossary).toContain('Missed-Window Guard')
    expect(glossary).toContain('/api/uploaded')

    const adrDir = path.join(root, 'docs/adr')
    const adrFiles = readdirSync(adrDir)
      .filter((name) => name.endsWith('.md') && name !== 'README.md')
      .sort()
    expect(adrFiles.length).toBeGreaterThanOrEqual(82)
    expect(adrFiles).toContain('0080-upload-tiktok-organik-review-kesiapan-dan-antrean-keranjang-tertunda.md')
    expect(adrFiles).toContain('0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md')
    expect(adrFiles).toContain('0082-kontrol-jadwal-resolusi-unknown-dan-penamaan-canonical-uploaded-content.md')

    const index = readRepoFile('docs/adr/README.md')
    for (const file of adrFiles) {
      expect(index, `docs/adr/README.md missing ${file}`).toContain(`(${file})`)
    }

    for (const match of index.matchAll(/\]\(([^)]+\.md)\)/g)) {
      const target = match[1]
      const resolved = path.resolve(adrDir, target)
      expect(existsSync(resolved), `dead ADR README link: ${target}`).toBe(true)
    }
  })
})
