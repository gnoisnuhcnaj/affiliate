/**
 * Seed demo/dummy data THROUGH the HTTP API (the same surface the UI uses) —
 * never touches the database directly, so it works identically against local
 * PGlite and production Postgres.
 *
 * Usage:
 *   pnpm seed:demo                # targets http://localhost:3000 (needs pnpm dev running)
 *   pnpm seed:demo -- --env prod  # targets https://affiliate.livougroup.com (reads .env.production)
 *   pnpm seed:demo -- --base-url http://localhost:3001  # any other running instance (local only)
 *
 * Idempotency: photo upload skips by productName; collections/accounts/hunts
 * skip on conflict. Reruns add a new metrics snapshot but create no duplicates.
 *
 * Photos are generated solid-color placeholder PNGs (no image libraries needed)
 * uploaded through the target's own upload endpoint, which stores them in R2.
 *
 * All dummy rows carry the 🧪 marker in free-text fields; Hermes accounts use
 * the dummy_ username prefix. Cleanup is manual (dashboard API deletes cover
 * collections/accounts/photos; hunts/tasks/postings need DB access).
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const PROD_URL = 'https://affiliate.livougroup.com'

// Gallery photos linked to registered products (links snapshotted from the
// product at upload). 10 of them so a collection album can demo the 9-cell
// collage "+N" blur.
const GALLERY_LINKED_PHOTOS = [
  { slug: 'dummy-serum-a', rgb: [236, 72, 153] as [number, number, number], productName: 'Serum Glowing', picName: '🧪 PIC Demo' },
  { slug: 'dummy-serum-b', rgb: [244, 114, 182] as [number, number, number], productName: 'Serum Glowing', picName: '🧪 PIC Demo' },
  { slug: 'dummy-serum-c', rgb: [251, 146, 160] as [number, number, number], productName: 'Serum Glowing', picName: '🧪 PIC Demo' },
  { slug: 'dummy-serum-d', rgb: [232, 121, 249] as [number, number, number], productName: 'Serum Glowing', picName: '🧪 PIC Demo' },
  { slug: 'dummy-serum-e', rgb: [192, 38, 211] as [number, number, number], productName: 'Serum Glowing', picName: '🧪 PIC Demo' },
  { slug: 'dummy-tas-a', rgb: [59, 130, 246] as [number, number, number], productName: 'Tas Selempang Kanvas', picName: '🧪 PIC Demo' },
  { slug: 'dummy-tas-b', rgb: [96, 165, 250] as [number, number, number], productName: 'Tas Selempang Kanvas', picName: '🧪 PIC Demo' },
  { slug: 'dummy-tas-c', rgb: [14, 165, 233] as [number, number, number], productName: 'Tas Selempang Kanvas', picName: '🧪 PIC Demo' },
  { slug: 'dummy-tas-d', rgb: [6, 182, 212] as [number, number, number], productName: 'Tas Selempang Kanvas', picName: '🧪 PIC Demo' },
  { slug: 'dummy-tas-e', rgb: [20, 184, 166] as [number, number, number], productName: 'Tas Selempang Kanvas', picName: '🧪 PIC Demo' },
] as const

// One gallery photo WITHOUT a product link — demonstrates the legacy fallback.
const GALLERY_UNLINKED_PHOTO = {
  slug: 'dummy-legacy',
  rgb: [245, 158, 11] as [number, number, number],
  productName: '🧪 Foto Tanpa Produk',
  brand: '🧪 Livou',
  picName: '🧪 PIC Demo',
  affiliateLink: 'https://shopee.co.id/dummy/legacy',
} as const

const ACCOUNTS = [
  { username: 'dummy.hermes01', dailyLimit: 50 },
  { username: 'dummy.hermes02', dailyLimit: 30 },
] as const

// Dummy registered products (registry is separate from gallery photos).
const REGISTERED_PRODUCTS = [
  {
    slug: 'dummy-reg-serum',
    rgb: [16, 185, 129] as [number, number, number], // green
    brand: '🧪 Livou',
    name: 'Serum Glowing',
    shopeeLink: 'https://shopee.co.id/dummy/reg-serum-glowing',
    tiktokLink: 'https://www.tiktok.com/shop/dummy-reg-serum',
    picName: '🧪 PIC Demo',
  },
  {
    slug: 'dummy-reg-tas',
    rgb: [245, 158, 11] as [number, number, number], // amber
    brand: '🧪 Livou',
    name: 'Tas Selempang Kanvas',
    shopeeLink: 'https://shopee.co.id/dummy/reg-tas-kanvas',
    tiktokLink: '',
    picName: '🧪 PIC Demo',
  },
] as const

const COLLECTIONS = [
  {
    name: '🧪 Skincare Rutin Livou',
    captionTemplate: '🧪 Racun skincare! Cek {link} sebelum kehabisan ✨',
    notes: 'Dummy data — koleksi demo untuk uji sistem',
    status: 'active' as const,
  },
  {
    name: '🧪 Fashion Hits Minggu Ini',
    captionTemplate: '🧪 OOTD kece ada di {link} 🔥',
    notes: 'Dummy data — koleksi demo (paused)',
    status: 'paused' as const,
  },
] as const

const HUNTS = [
  {
    slug: 'A1dummyhunt',
    authorUsername: 'dummy_viral',
    postText: '🧪 Skincare routine pagi ini, glowing parah! ✨',
    metrics: { likes: 15200, replies: 340, reposts: 210, quotes: 12 },
    outcome: 'done' as const,
  },
  {
    slug: 'B2dummyhunt',
    authorUsername: 'dummy_fashion',
    postText: '🧪 OOTD weekend, tasnya pada nanya 🛍️',
    metrics: { likes: 8900, replies: 190, reposts: 95, quotes: 7 },
    outcome: 'failed' as const,
  },
  {
    slug: 'C3dummyhunt',
    authorUsername: 'dummy_kuliner',
    postText: '🧪 Racun belanja lagi, dompet menangis 😭',
    metrics: { likes: 23400, replies: 610, reposts: 402, quotes: 31 },
    outcome: 'pending' as const, // never assigned — shows "pending" in Tracker
  },
  {
    slug: 'D4dummyhunt',
    authorUsername: 'dummy_tekno',
    postText: '🧪 Konten gaje tapi FYP terus 😅',
    metrics: { likes: 45, replies: 2, reposts: 0, quotes: 0 },
    outcome: 'skipped' as const,
  },
] as const

// ---------- env handling ----------

function parseEnvFile(filePath: string): Record<string, string> {
  const vars: Record<string, string> = {}
  if (!fs.existsSync(filePath)) return vars
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_0-9]+)=(.*)$/)
    if (match) vars[match[1]] = match[2].trim()
  }
  return vars
}

const args = process.argv.slice(2)
const envIdx = args.indexOf('--env')
const envName = envIdx >= 0 ? args[envIdx + 1] : undefined
if (envName !== undefined && envName !== 'local' && envName !== 'prod') {
  console.error(`--env harus "local" atau "prod" (dapat: ${envName})`)
  process.exit(1)
}
const baseUrlIdx = args.indexOf('--base-url')
const baseUrlOverride = baseUrlIdx >= 0 ? args[baseUrlIdx + 1] : undefined
if (baseUrlOverride !== undefined && !/^https?:\/\//.test(baseUrlOverride)) {
  console.error(`--base-url harus URL http(s) (dapat: ${baseUrlOverride})`)
  process.exit(1)
}
const target: 'local' | 'prod' = envName === 'prod' ? 'prod' : 'local'

// local: .env carries AGENT_API_KEY. prod: secrets live in .env.production
// (gitignored) — never in the repo.
const envVars =
  target === 'prod' ? parseEnvFile(path.join(process.cwd(), '.env.production')) : parseEnvFile(path.join(process.cwd(), '.env'))

const BASE_URL = target === 'prod' ? PROD_URL : baseUrlOverride ?? 'http://localhost:3000'
const API_KEY = envVars.AGENT_API_KEY
if (!API_KEY) {
  console.error(`AGENT_API_KEY tidak ditemukan di ${target === 'prod' ? '.env.production' : '.env'} — tidak bisa mengisi Tracker.`)
  process.exit(1)
}
if (target === 'prod') {
  console.log(`⚠️  TARGET PRODUKSI: ${BASE_URL}`)
}

// ---------- HTTP helpers ----------

async function api<T>(method: string, urlPath: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const parsed = (text ? JSON.parse(text) : null) as { error?: string } & T
  if (!res.ok) throw new Error(`${method} ${urlPath} -> ${res.status}: ${parsed?.error ?? text}`)
  return parsed
}

const authHeaders = { authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' }

async function agentApi<T>(method: string, urlPath: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: authHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const parsed = (text ? JSON.parse(text) : null) as { error?: string } & T
  if (!res.ok) throw new Error(`${method} ${urlPath} -> ${res.status}: ${parsed?.error ?? text}`)
  return parsed
}

function step(name: string): void {
  console.log(`\n--- ${name} ---`)
}

// Minimal solid-color PNG generator (8-bit RGB) — no image libraries needed.
function crc32(buf: Uint8Array): number {
  let c = ~0
  for (const byte of buf) {
    c ^= byte
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData))
  return Buffer.concat([length, typeAndData, crc])
}

function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor RGB
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ])
}

// ---------- main flow ----------

async function main() {
  // 0. Sanity check + agent heartbeat
  const health = await api<{ photos: unknown[] }>('GET', '/api/photos')
  console.log(`Target ${BASE_URL} hidup. Foto saat ini: ${health.photos.length}`)
  await agentApi('POST', '/api/agent/heartbeat', {})

  // 1. Accounts (idempotent: 409 on duplicate username)
  step('Akun Hermes')
  for (const account of ACCOUNTS) {
    try {
      await api('POST', '/api/accounts', account)
      console.log(`  + ${account.username} (limit ${account.dailyLimit})`)
    } catch (error) {
      if (String(error).includes('409')) {
        console.log(`  ~ ${account.username} sudah ada, skip`)
      } else {
        throw error
      }
    }
  }

  // 2. Registered products first (registry is separate from gallery photos) —
  // gallery photos below link to these by id.
  step('Registry produk')
  const existingProducts = await api<{ products: Array<{ id: string; brand: string; name: string }> }>('GET', '/api/products')
  const productIdByName = new Map<string, string>()
  for (const product of REGISTERED_PRODUCTS) {
    const found = existingProducts.products.find((p) => p.brand === product.brand && p.name === product.name)
    if (found) {
      console.log(`  ~ ${product.brand} — ${product.name} sudah terdaftar, skip`)
      productIdByName.set(product.name, found.id)
      continue
    }
    const bytes = solidPng(800, 800, product.rgb)
    const form = new FormData()
    form.append('photo', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), `${product.slug}.png`)
    form.append('brand', product.brand)
    form.append('name', product.name)
    form.append('shopeeLink', product.shopeeLink)
    form.append('tiktokLink', product.tiktokLink)
    form.append('picName', product.picName)
    const res = await fetch(`${BASE_URL}/api/products`, { method: 'POST', body: form })
    const result = (await res.json()) as { product?: { id: string }; error?: string }
    if (!res.ok || !result.product) {
      throw new Error(`Register ${product.slug} gagal -> ${res.status}: ${result.error}`)
    }
    productIdByName.set(product.name, result.product.id)
    console.log(`  + ${product.brand} — ${product.name} (${bytes.length} bytes)`)
  }

  // 3. Gallery photos: 10 linked to products (links snapshotted from the
  // product) + 1 unlinked photo as the legacy-fallback example.
  step('Gallery foto')
  const existing = await api<{ photos: Array<{ id: string; productId: string | null; productName: string }> }>('GET', '/api/photos')
  const photoIds: string[] = []
  const uploadOne = async (filename: string, bytes: Buffer, picName: string, productId: string | null, productName: string): Promise<string> => {
    const form = new FormData()
    form.append('photos', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), filename)
    form.append('pics', picName)
    if (productId) form.append('productId', productId)
    const res = await fetch(`${BASE_URL}/api/photos`, { method: 'POST', body: form })
    const result = (await res.json()) as { added?: Array<{ id: string }>; errors?: string[] }
    if (!res.ok || !result.added?.length) {
      throw new Error(`Upload ${filename} gagal -> ${res.status}: ${JSON.stringify(result.errors ?? result)}`)
    }
    console.log(`  + ${productName} (${bytes.length} bytes)`)
    return result.added[0].id
  }
  // Idempotency: the server generates filenames, so dedupe by counting photos
  // already linked to each product — upload only the missing ones.
  const seededPerProduct = new Map<string, number>()
  for (const photo of existing.photos) {
    if (photo.productId) seededPerProduct.set(photo.productId, (seededPerProduct.get(photo.productId) ?? 0) + 1)
  }
  const uploadedThisRun = new Map<string, number>()
  for (const source of GALLERY_LINKED_PHOTOS) {
    const productId = productIdByName.get(source.productName)
    if (!productId) throw new Error(`Produk "${source.productName}" tidak ditemukan — seed produk dulu`)
    const totalForProduct = GALLERY_LINKED_PHOTOS.filter((s) => s.productName === source.productName).length
    const have = (seededPerProduct.get(productId) ?? 0) + (uploadedThisRun.get(productId) ?? 0)
    if (have >= totalForProduct) {
      console.log(`  ~ ${source.productName} sudah cukup (${totalForProduct}), skip upload`)
      continue
    }
    photoIds.push(await uploadOne(`${source.slug}.png`, solidPng(800, 800, source.rgb), source.picName, productId, source.productName))
    uploadedThisRun.set(productId, (uploadedThisRun.get(productId) ?? 0) + 1)
  }
  // Unlinked fallback photo uses the legacy per-photo fields.
  const unlinkedFound = existing.photos.find((p) => p.productName === GALLERY_UNLINKED_PHOTO.productName)
  if (unlinkedFound) {
    console.log(`  ~ ${GALLERY_UNLINKED_PHOTO.productName} sudah ada, skip upload`)
    photoIds.push(unlinkedFound.id)
  } else {
    const form = new FormData()
    const bytes = solidPng(800, 800, GALLERY_UNLINKED_PHOTO.rgb)
    form.append('photos', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), `${GALLERY_UNLINKED_PHOTO.slug}.png`)
    form.append('links', GALLERY_UNLINKED_PHOTO.affiliateLink)
    form.append('productNames', GALLERY_UNLINKED_PHOTO.productName)
    form.append('brands', GALLERY_UNLINKED_PHOTO.brand)
    form.append('pics', GALLERY_UNLINKED_PHOTO.picName)
    const res = await fetch(`${BASE_URL}/api/photos`, { method: 'POST', body: form })
    const result = (await res.json()) as { added?: Array<{ id: string }>; errors?: string[] }
    if (!res.ok || !result.added?.length) {
      throw new Error(`Upload ${GALLERY_UNLINKED_PHOTO.slug} gagal -> ${res.status}: ${JSON.stringify(result.errors ?? result)}`)
    }
    photoIds.push(result.added[0].id)
    console.log(`  + ${GALLERY_UNLINKED_PHOTO.productName} (${bytes.length} bytes)`)
  }

  // 4. Collections + attach photos. Collection 2 is paused immediately after
  // creation so hunts 1-4 all get tasks on the active collection only.
  step('Koleksi')
  const existingCollections = await api<{ collections: Array<{ id: string; name: string }> }>('GET', '/api/collections')
  for (const collection of COLLECTIONS) {
    let id = existingCollections.collections.find((c) => c.name === collection.name)?.id
    if (!id) {
      const created = await api<{ id: string }>('POST', '/api/collections', collection)
      id = created.id
      if (collection.status === 'paused') {
        await api('PATCH', `/api/collections/${id}`, { status: 'paused' })
      }
      console.log(`  + ${collection.name} (${collection.status})`)
    } else {
      console.log(`  ~ ${collection.name} sudah ada, skip create`)
    }
    const attach = await api<{ added: number; skipped: number }>('POST', `/api/collections/${id}/photos`, { photoIds })
    console.log(`    foto di album: +${attach.added}, skip ${attach.skipped}`)
  }

  // 5. Hunts via the agent API (each report auto-generates a task for active collections)
  step('Hunting')
  const huntIds: string[] = []
  for (const hunt of HUNTS) {
    const result = await agentApi<{ id: string; created: boolean }>('POST', '/api/agent/hunts', {
      postUrl: `https://www.threads.net/@${hunt.authorUsername}/post/${hunt.slug}`,
      authorUsername: hunt.authorUsername,
      postText: hunt.postText,
      metrics: hunt.metrics,
    })
    huntIds.push(result.id)
    console.log(`  ${result.created ? '+' : '~'} @${hunt.authorUsername} (${hunt.outcome}) ${result.created ? '' : 'sudah ada, metrics snapshot baru'}`)
  }

  // 6. One hunt that never gets a task: skipped right after reporting, so
  // generateTasks (called inside reportHunt) finds it non-'new' and skips it.
  step('Hunt skipped (tanpa task)')
  const skippedHunt = await agentApi<{ id: string; created: boolean }>('POST', '/api/agent/hunts', {
    postUrl: 'https://www.threads.net/@dummy_kacau/post/E5dummyhunt',
    authorUsername: 'dummy_kacau',
    postText: '🧪 Konten tidak relevan — contoh hunt yang di-skip',
    metrics: { likes: 3, replies: 0, reposts: 0, quotes: 0 },
  })
  await api('POST', `/api/hunts/${skippedHunt.id}/skip`, {})
  console.log(`  + hunt @dummy_kacau -> status skipped`)

  // 7. Run the agent cycle: one done posting + one failed task
  step('Siklus agent (Tracker)')
  const assigned = await agentApi<{
    tasks: Array<{ taskId: string; postUrl: string; affiliateLink: string; accountUsername: string }>
  }>('GET', '/api/agent/tasks?limit=2')
  if (assigned.tasks.length < 2) {
    console.log(`  ⚠ hanya ${assigned.tasks.length} task ter-assign (butuh 2) — cek akun aktif & koleksi active`)
  }
  const [doneTask, failedTask] = assigned.tasks
  if (doneTask) {
    await agentApi('POST', `/api/agent/tasks/${doneTask.taskId}/claim`, {})
    await agentApi('POST', '/api/agent/postings', {
      taskId: doneTask.taskId,
      commentPermalink: `https://www.threads.net/@${doneTask.accountUsername}/post/CMT${doneTask.taskId.slice(0, 8)}`,
      captionUsed: `🧪 Racun! Cek di sini: ${doneTask.affiliateLink}`,
      postedAt: new Date().toISOString(),
      // Target-post snapshot (content + engagement at the moment of commenting)
      targetSnapshot: {
        authorUsername: 'dummy_viral',
        postText: '🧪 Skincare routine pagi ini, glowing parah! ✨',
        metrics: { likes: 15200, replies: 340, reposts: 210, quotes: 12 },
      },
    })
    console.log(`  + posting oleh @${doneTask.accountUsername} untuk ${doneTask.postUrl}`)
  }
  if (failedTask) {
    await agentApi('POST', `/api/agent/tasks/${failedTask.taskId}/claim`, {})
    await agentApi('POST', `/api/agent/tasks/${failedTask.taskId}/failed`, { reason: '🧪 dummy: postingan target sudah dihapus' })
    console.log(`  + task @${failedTask.accountUsername} gagal untuk ${failedTask.postUrl} (bisa di-reset dari Tracker)`)
  }

  // 8. Summary
  step('Ringkasan')
  const after = await api<{ photos: unknown[] }>('GET', '/api/photos')
  const afterCollections = await api<{ collections: unknown[] }>('GET', '/api/collections')
  const afterAccounts = await api<{ accounts: unknown[] }>('GET', '/api/accounts')
  const afterProducts = await api<{ products: unknown[] }>('GET', '/api/products')
  console.log(
    `  foto: ${after.photos.length} | produk: ${afterProducts.products.length} | koleksi: ${afterCollections.collections.length} | akun: ${afterAccounts.accounts.length} | hunts: ${huntIds.length + 1}`,
  )
  console.log(`\nSelesai ✅ Cek halaman Overview, Gallery, Produk, Koleksi, Hunting, Tracker, dan Akun di ${BASE_URL}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
