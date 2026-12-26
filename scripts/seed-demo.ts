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
 * Idempotency: photo upload skips by productName; accounts/hunts skip on
 * conflict. Reruns add a new metrics snapshot but create no duplicates.
 *
 * Photos are generated solid-color placeholder PNGs (no image libraries needed)
 * uploaded through the target's own upload endpoint, which stores them in R2.
 *
 * All dummy rows carry the 🧪 marker in free-text fields; Hermes accounts use
 * the dummy_ username prefix. Cleanup is manual (dashboard API deletes
 * accounts/photos; hunts/tasks/postings need DB access).
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const PROD_URL = 'https://affiliate.livougroup.com'

// Name of the PIC-only team member the seeded content is attributed to. Both
// /api/products and /api/contents need a real member ID (ADR-0010), not a
// free-text name — see ensureDemoPic().
const DEMO_PIC_NAME = '🧪 PIC Demo'

// Library contents linked to registered products (links snapshotted from the
// product at upload). 10 of them so the grid has enough items to page through.
const GALLERY_LINKED_PHOTOS = [
  { slug: 'dummy-serum-a', rgb: [236, 72, 153] as [number, number, number], productName: 'Serum Glowing' },
  { slug: 'dummy-serum-b', rgb: [244, 114, 182] as [number, number, number], productName: 'Serum Glowing' },
  { slug: 'dummy-serum-c', rgb: [251, 146, 160] as [number, number, number], productName: 'Serum Glowing' },
  { slug: 'dummy-serum-d', rgb: [232, 121, 249] as [number, number, number], productName: 'Serum Glowing' },
  { slug: 'dummy-serum-e', rgb: [192, 38, 211] as [number, number, number], productName: 'Serum Glowing' },
  { slug: 'dummy-tas-a', rgb: [59, 130, 246] as [number, number, number], productName: 'Tas Selempang Kanvas' },
  { slug: 'dummy-tas-b', rgb: [96, 165, 250] as [number, number, number], productName: 'Tas Selempang Kanvas' },
  { slug: 'dummy-tas-c', rgb: [14, 165, 233] as [number, number, number], productName: 'Tas Selempang Kanvas' },
  { slug: 'dummy-tas-d', rgb: [6, 182, 212] as [number, number, number], productName: 'Tas Selempang Kanvas' },
  { slug: 'dummy-tas-e', rgb: [20, 184, 166] as [number, number, number], productName: 'Tas Selempang Kanvas' },
] as const

// One MULTI-product gallery photo (ADR-0008): features BOTH dummy products,
// serum first so it stays the primary ({link}) product.
const GALLERY_MULTI_PRODUCT_PHOTO = {
  slug: 'dummy-multi',
  rgb: [245, 158, 11] as [number, number, number],
} as const

// Akun Hermes untuk tugas agent. Create di /api/accounts menuntut identitas
// lengkap (ADR-0009) — email+password dummy ikut dikirim. Password sengaja
// memuat '!' (bukan kredensial nyata; lolos pemindai pre-commit).
// Platform wajib sejak ADR-0009 menyatukan registry akun — Hermes menyebar
// komentar di Threads, jadi kedua akun agent ber-platform 'threads'.
const ACCOUNTS = [
  { platform: 'threads', username: 'dummy.hermes01', dailyLimit: 50, email: 'dummy.hermes01@livou.id', password: 'dummy!hermes01' },
  { platform: 'threads', username: 'dummy.hermes02', dailyLimit: 30, email: 'dummy.hermes02@livou.id', password: 'dummy!hermes02' },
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
  },
  {
    slug: 'dummy-reg-tas',
    rgb: [245, 158, 11] as [number, number, number], // amber
    brand: '🧪 Livou',
    name: 'Tas Selempang Kanvas',
    shopeeLink: 'https://shopee.co.id/dummy/reg-tas-kanvas',
    // Kosong di sini sejak awal, tapi upload gallery Mandatory memintanya
    // (2026-09-18) — produk tanpa link TikTok tidak bisa masuk Content sama sekali.
    tiktokLink: 'https://www.tiktok.com/shop/dummy-reg-tas',
  },
] as const

// Template caption global (ADR-0012) — placeholder {produk} dan {link} diisi
// dari product list Content saat payload agent dibuat.
const CAPTION_TEMPLATE = '🧪 Racun! {produk} ada di {link} 🔥'

// Akun Sosmed untuk halaman /uploaded — seeding lewat registry tunggal
// /api/accounts (ADR-0009). Create menuntut identitas lengkap, jadi tiap
// entri membawa email+password dummy; dedupe per platform → nama sama di
// platform beda tetap dua baris.
const SOCIAL_ACCOUNTS = [
  {
    username: '@livou.dummy',
    platform: 'threads',
    handledBy: 'agent',
    email: 'livou.dummy@livou.id',
    password: 'dummy!livou-threads',
  },
  {
    username: '@livoudummy',
    platform: 'tiktok',
    handledBy: 'human',
    email: 'livoudummy@livou.id',
    password: 'dummy!livoudummy-tiktok',
  },
  {
    username: '@livou.dummy',
    platform: 'instagram',
    handledBy: 'human',
    email: 'livou.dummy.ig@livou.id',
    password: 'dummy!livou-instagram',
  },
] as const

// Unggahan dummy: link host HARUS cocok dengan platform (detectPlatform).
// daysAgo menyebarkan tanggal upload supaya urutan tabel realistis.
// productNames merujuk REGISTERED_PRODUCTS by name — TikTok sengaja satu
// produk (kasus satu-brand), platform lain mendemokan multi-produk.
const UNGGAHANS = [
  {
    accountName: '@livou.dummy',
    platform: 'threads',
    linkUpload: 'https://www.threads.net/@livou.dummy/post/CdgDummySeed01',
    daysAgo: 6,
    productNames: ['Serum Glowing', 'Tas Selempang Kanvas'],
    caption: '🧪 Glow yang bikin nyesel kalau skip! Serum andalan, cek keranjang kuning 🧺✨ #racuntiktok',
    music: 'Slow Dancing in the Dark — Joji (sped up)',
    notes: '🧪 Data demo — performa paling kuat',
  },
  {
    accountName: '@livoudummy',
    platform: 'tiktok',
    linkUpload: 'https://www.tiktok.com/@livoudummy/video/7412345678901234567',
    daysAgo: 4,
    productNames: ['Serum Glowing'],
    caption: '🧪 POV: nemu tas kanvas yang muat laptop + dompet + masa depan 😭👜 #TikTokShop',
    music: 'Original sound — livoudummy',
    notes: '🧪 Data demo — FYP, banyak save',
  },
  {
    accountName: '@livou.dummy',
    platform: 'instagram',
    linkUpload: 'https://www.instagram.com/p/CdgDummySeed02',
    daysAgo: 2,
    productNames: ['Tas Selempang Kanvas'],
    caption: '🧪 Skincare rutin yang bikin checkout tanpa mikir 🛒✨ Link di bio!',
    music: null,
    notes: null,
  },
  {
    accountName: '@livou.dummy',
    platform: 'threads',
    linkUpload: 'https://www.threads.net/@livou.dummy/post/CdgDummySeed03',
    daysAgo: 0,
    productNames: ['Serum Glowing'],
    caption: null,
    music: null,
    notes: null,
  },
] as const

// Dua snapshot metrik per unggahan (48h lalu vs sekarang) supaya kolom delta
// terisi. Kunci mengikuti METRIC_LABELS di lib/metrics-format.ts. Baris terakhir
// sengaja tanpa commerce supaya kolom Sales/Revenue juga mendemokan nilai kosong.
const UNGGAHAN_METRICS = [
  { views: 12400, likes: 861, comments: 64, shares: 41, klikEtalase: 318, sales: 12, revenue: 1_250_000 },
  { views: 45200, likes: 3210, comments: 182, shares: 95, saves: 214, klikEtalase: 964, sales: 45, revenue: 4_680_000 },
  { views: 8210, likes: 405, comments: 33, shares: 12, klikEtalase: 207, sales: 8, revenue: 840_000 },
  { views: 2630, likes: 151, comments: 9, shares: 4 },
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

/**
 * Dashboard routes sit behind a session cookie when auth is enabled
 * (SESSION_SECRET or the legacy DASHBOARD_PASSWORD fallback set). Login now
 * uses per-staff credentials (ADR-0010): STAFF_USERNAME / STAFF_PASSWORD from
 * the env file. Without them (auth disabled) no login is needed. Returns the
 * raw Cookie header value or null.
 */
async function loginSession(): Promise<string | null> {
  const authEnabled = !!(envVars.SESSION_SECRET ?? envVars.DASHBOARD_PASSWORD ?? process.env.SESSION_SECRET ?? process.env.DASHBOARD_PASSWORD)
  const username = envVars.STAFF_USERNAME ?? process.env.STAFF_USERNAME
  const password = envVars.STAFF_PASSWORD ?? process.env.STAFF_PASSWORD
  if (!authEnabled) return null
  if (!username || !password) {
    throw new Error('Dashboard terkunci: set STAFF_USERNAME dan STAFF_PASSWORD di env file (kredensial staff admin) agar seed bisa login')
  }
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: new URL(BASE_URL).origin },
    body: JSON.stringify({ username, password }),
  })
  const result = (await res.json()) as { error?: string }
  if (!res.ok) throw new Error(`Login dashboard gagal -> ${res.status}: ${result.error}`)
  const raw = res.headers.getSetCookie().find((c) => c.startsWith('dash_session='))
  if (!raw) throw new Error('Cookie dash_session tidak ada pada respons login')
  console.log('Login dashboard OK — pakai sesi cookie untuk API')
  return raw.split(';')[0]
}

let sessionCookie: string | null = null

/** Dashboard mutations are same-origin only, so scripts must name the origin too. */
function dashboardHeaders(): Record<string, string> {
  return { origin: new URL(BASE_URL).origin, ...(sessionCookie ? { cookie: sessionCookie } : {}) }
}

async function api<T>(method: string, urlPath: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...dashboardHeaders(),
    },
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

/**
 * The team member ID the seeded content is attributed to.
 *
 * PIC is a REAL team member (ADR-0010): both /api/products and /api/contents
 * resolve `picMemberId`/`pic` against `team_members` and reject anything not
 * stored there. On a fresh target there is no member yet, so the script
 * creates its own PIC-only member (no username/password → no login, so no
 * credential is introduced). Needs an admin session: POST /api/team is
 * admin-only, so a STAFF_* editor account cannot run the seed.
 */
async function ensureDemoPic(): Promise<string> {
  const { members } = await api<{ members: Array<{ id: string; name: string; type: string }> }>('GET', '/api/team')
  const found = members.find((m) => m.name === DEMO_PIC_NAME)
  if (found) {
    console.log(`  ~ PIC "${DEMO_PIC_NAME}" sudah ada (${found.id})`)
    return found.id
  }
  const member = await api<{ id: string }>('POST', '/api/team', { name: DEMO_PIC_NAME, type: 'human' })
  console.log(`  + PIC "${DEMO_PIC_NAME}" dibuat (${member.id})`)
  return member.id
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

/**
 * Register one Akun in the unified registry, tolerating a duplicate.
 *
 * Extracted because gallery upload now needs a TikTok Akun (2026-09-18) and the
 * social accounts are seeded in a later step: the same account is registered
 * twice, and only the 409 path makes that harmless.
 */
async function registerAccount(account: (typeof SOCIAL_ACCOUNTS)[number]): Promise<void> {
  try {
    await api('POST', '/api/accounts', account)
    console.log(`  + ${account.username} (${account.platform}, ${account.handledBy})`)
  } catch (error) {
    if (String(error).includes('409')) {
      console.log(`  ~ ${account.username} @${account.platform} sudah ada, skip`)
    } else {
      throw error
    }
  }
}

/** The id of the seeded TikTok Akun, by the same username the seed registers. */
async function resolveTiktokAccountId(): Promise<string> {
  const account = SOCIAL_ACCOUNTS.find((a) => a.platform === 'tiktok')
  if (!account) throw new Error('SOCIAL_ACCOUNTS tidak punya akun tiktok')
  const registry = await api<{ accounts: Array<{ id: string; username: string; platform: string }> }>(
    'GET',
    '/api/accounts',
  )
  const found = registry.accounts.find((a) => a.username === account.username && a.platform === 'tiktok')
  if (!found) throw new Error(`Akun TikTok "${account.username}" tidak ditemukan setelah didaftarkan`)
  return found.id
}

async function main() {
  // 0. Session login (skip saat auth disabled) + sanity check + agent heartbeat
  sessionCookie = await loginSession()
  const health = await api<{ contents: unknown[] }>('GET', '/api/contents')
  console.log(`Target ${BASE_URL} hidup. Foto saat ini: ${health.contents.length}`)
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
  // gallery photos below link to these by id. PIC must exist first: both
  // registration routes resolve it to a real team member.
  step('PIC demo')
  const picMemberId = await ensureDemoPic()

  step('Registry produk')
  const existingProducts = await api<{ products: Array<{ id: string; brand: string; name: string; tiktokLink: string | null }> }>('GET', '/api/products')
  const productIdByName = new Map<string, string>()
  for (const product of REGISTERED_PRODUCTS) {
    const found = existingProducts.products.find((p) => p.brand === product.brand && p.name === product.name)
    if (found) {
      // Produk yang ter-seed versi lama bisa terlahir tanpa tiktokLink, dan
      // gallery upload sekarang mewajibkannya. Melengkapi yang kosong membuat
      // seed bisa dijalankan ulang pada database lama tanpa reset.
      if (!found.tiktokLink && product.tiktokLink) {
        await api('PATCH', `/api/products/${found.id}`, { tiktokLink: product.tiktokLink })
        console.log(`  ~ ${product.name} — lengkapi tiktokLink`)
      } else {
        console.log(`  ~ ${product.brand} — ${product.name} sudah terdaftar, skip`)
      }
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
    form.append('picMemberId', picMemberId)
    const res = await fetch(`${BASE_URL}/api/products`, {
      method: 'POST',
      body: form,
      headers: dashboardHeaders(),
    })
    const result = (await res.json()) as { product?: { id: string }; error?: string }
    if (!res.ok || !result.product) {
      throw new Error(`Register ${product.slug} gagal -> ${res.status}: ${result.error}`)
    }
    productIdByName.set(product.name, result.product.id)
    console.log(`  + ${product.brand} — ${product.name} (${bytes.length} bytes)`)
  }

  // 3. Gallery photos: 10 single-product photos (links snapshotted from the
  // product) + 1 multi-product demo content (ADR-0008 — produk wajib ≥1).
  step('Gallery foto')
  const existing = await api<{ contents: Array<{ id: string; products: Array<{ productId: string | null }> }> }>('GET', '/api/contents')
  const uploadOne = async (
    filename: string,
    bytes: Buffer,
    productIds: string[],
    productName: string,
  ): Promise<string> => {
    const form = new FormData()
    form.append('contents', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), filename)
    // Jenis is derived server-side from this queue: one photo → single_photo.
    form.append('mediaKinds', 'photo')
    form.append('pic', picMemberId)
    // Wajib sejak 2026-09-03 (f994a60). Sayang sekali nilai tetap: menunjukkan
    // Metode Creation di /uploaded, jadi data dummy yang tidak menyalinnya
    // membuat kolom itu kosong di setiap baris.
    form.append('creationMethod', 'ai_generate')
    // No TikTok pair here: the upload form dropped those fields on 2026-09-25,
    // and the source publication is recorded from the panel's TikTok row. The
    // backfill call further down fills it in, so the demo data still reaches
    // the queue the same way an operator would.
    for (const pid of productIds) form.append('productIds', pid)
    const res = await fetch(`${BASE_URL}/api/contents`, {
      method: 'POST',
      body: form,
      headers: dashboardHeaders(),
    })
    const result = (await res.json()) as { added?: Array<{ id: string }>; errors?: string[] }
    if (!res.ok || !result.added?.length) {
      throw new Error(`Upload ${filename} gagal -> ${res.status}: ${JSON.stringify(result.errors ?? result)}`)
    }
    console.log(`  + ${productName} (${bytes.length} bytes)`)
    return result.added[0].id
  }
  // Idempotency: the server generates filenames, so dedupe by counting photos
  // whose PRIMARY product (products[0]) is each one — upload only the missing.
  const seededPerProduct = new Map<string, number>()
  for (const photo of existing.contents) {
    const primaryId = photo.products[0]?.productId
    if (primaryId) seededPerProduct.set(primaryId, (seededPerProduct.get(primaryId) ?? 0) + 1)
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
    await uploadOne(
      `${source.slug}.png`,
      solidPng(800, 800, source.rgb),
      [productId],
      source.productName,
    )
    uploadedThisRun.set(productId, (uploadedThisRun.get(productId) ?? 0) + 1)
  }
  // Multi-product demo content: BOTH dummy products on one content, serum
  // first so it is the primary ({link}) product. Detected by its >1 products.
  const multiSerumId = productIdByName.get('Serum Glowing')
  const multiTasId = productIdByName.get('Tas Selempang Kanvas')
  if (!multiSerumId || !multiTasId) throw new Error('Produk dummy tidak ditemukan — seed produk dulu')
  const multiFound = existing.contents.find((p) => p.products.length > 1)
  if (multiFound) {
    console.log('  ~ konten multi-produk sudah ada, skip upload')
  } else {
    await uploadOne(
      `${GALLERY_MULTI_PRODUCT_PHOTO.slug}.png`,
      solidPng(800, 800, GALLERY_MULTI_PRODUCT_PHOTO.rgb),
      [multiSerumId, multiTasId],
      '🧪 Konten Multi-Produk',
    )
  }

  // 3b. TikTok source publications. The upload form no longer asks for them
  // (2026-09-25) — a Content is created first and its source publication is
  // recorded afterwards from the panel's TikTok row. The seed does the same
  // through the same endpoint, so the demo data exercises the real path and
  // each Content ends up eligible for Auto Schedule.
  //
  // The account is registered here rather than at step 8 for the same reason
  // the form moved the field: the backfill needs an Akun id, and step 8 runs
  // after the hunts. Registering first also makes the 409 below harmless — the
  // later loop simply finds it already there.
  step('Unggahan TikTok (sumber Auto Schedule)')
  await registerAccount(SOCIAL_ACCOUNTS.find((a) => a.platform === 'tiktok')!)
  const tiktokAccountId = await resolveTiktokAccountId()
  const galleryAfterUpload = await api<{ contents: Array<{ id: string; products: Array<{ productId: string | null }> }> }>('GET', '/api/contents')
  let backfilled = 0
  for (const [index, photo] of galleryAfterUpload.contents.entries()) {
    // A Content with no product cannot be marketed, so there is no publication
    // to record for it; the queue would refuse the row anyway.
    if (photo.products.length === 0) continue
    try {
      await api('POST', '/api/auto-schedule/backfill-tiktok', {
        contentId: photo.id,
        accountId: tiktokAccountId,
        link: `https://www.tiktok.com/@livoudummy/video/7412345678${String(index).padStart(3, '0')}`,
        // Carries a clock, so the panel renders a time and not just a day —
        // the same precision the dialog asks an operator for.
        uploadedAt: `2026-09-${String(10 + (index % 14)).padStart(2, '0')}T14:30`,
        cartConfirmed: true,
      })
      backfilled++
    } catch (error) {
      // Already backfilled on an earlier run — the endpoint refuses a duplicate
      // TikTok Unggahan for one Content, which is the correct outcome here.
      if (!String(error).includes('sudah')) throw error
    }
  }
  console.log(`  + ${backfilled} unggahan TikTok dicatat`)

  // 4. Global caption template (ADR-0012) — tasks are built straight from
  // Content now, so there is no album to attach photos to anymore.
  step('Template caption')
  // The body key is `captionTemplate`, not `value` — the route reads that one
  // name and rejects anything else as empty.
  await api('PATCH', '/api/settings/caption', { captionTemplate: CAPTION_TEMPLATE })
  console.log(`  = "${CAPTION_TEMPLATE}"`)

  // 5. Hunts via the agent API (each report auto-generates a task on an
  // eligible Content, round-robin)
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
    console.log(`  ⚠ hanya ${assigned.tasks.length} task ter-assign (butuh 2) — cek akun aktif & Content dengan produk`)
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

  // 8. Akun Sosmed untuk /uploaded via registry tunggal /api/accounts
  // (idempotent: 409 on duplicate username+platform)
  step('Akun Sosmed')
  for (const account of SOCIAL_ACCOUNTS) {
    await registerAccount(account)
  }
  const socialAccounts = await api<{
    accounts: Array<{ id: string; username: string; platform: string }>
  }>('GET', '/api/accounts')

  // 9. Unggahan: foto library × akun sosmed, dedupe by linkUpload.
  step('Unggahan (/uploaded)')
  const allPhotos = await api<{ contents: Array<{ id: string }> }>('GET', '/api/contents')
  if (allPhotos.contents.length === 0) throw new Error('Tidak ada foto library — seed galeri dulu')
  const existingUnggahan = await api<{ unggahan: Array<{ linkUpload: string }> }>('GET', '/api/unggahan')
  const knownLinks = new Set(existingUnggahan.unggahan.map((u) => u.linkUpload))
  for (let i = 0; i < UNGGAHANS.length; i++) {
    const row = UNGGAHANS[i]
    if (knownLinks.has(row.linkUpload)) {
      console.log(`  ~ unggahan ${row.platform} sudah ada, skip`)
      continue
    }
    const account = socialAccounts.accounts.find((a) => a.username === row.accountName && a.platform === row.platform)
    if (!account) throw new Error(`Akun sosmed "${row.accountName}" (${row.platform}) tidak ditemukan`)
    const productIds = row.productNames
      .map((name) => productIdByName.get(name))
      .filter((id): id is string => id !== undefined)
    if (productIds.length !== row.productNames.length) {
      throw new Error(`Produk dummy belum terdaftar untuk ${row.linkUpload} — jalankan seed dari awal`)
    }
    // Rotate through library photos so each dummy post gets a different item.
    const contentId = allPhotos.contents[i % allPhotos.contents.length].id
    // A wall clock, not an instant: every step in the panel now renders one
    // shape — "19 September 2026, 14.30" — and this used to store a bare day, so
    // its rows read as the one place a completed step had no clock (reported
    // 2026-09-27). Both recording forms (the per-stage dialog, the TikTok
    // backfill) have required a time since 2026-09-24, so this was the last
    // writer that could not supply one.
    const uploadedAt = `${new Date(Date.now() - row.daysAgo * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10)}T14:30`
    await api('POST', '/api/unggahan', {
      contentId,
      platform: row.platform,
      socialAccountId: account.id,
      linkUpload: row.linkUpload,
      productIds,
      uploadedAt,
      caption: row.caption ?? undefined,
      music: row.music ?? undefined,
      ...(row.notes ? { notes: row.notes } : {}),
    })
    console.log(`  + ${row.platform} oleh ${row.accountName} (${uploadedAt})`)
  }

  // 10. Metrik engagement: dua snapshot per unggahan tanpa pengukuran (48h lalu
  // vs sekarang) supaya kolom delta terisi. Yang sudah terukur tidak diulang —
  // rerun tidak menumpuk snapshot.
  step('Metrik unggahan')
  const unggahanNow = await api<{
    unggahan: Array<{ id: string; linkUpload: string; latestMetrics: Record<string, number> | null }>
  }>('GET', '/api/unggahan')
  const metricsByLink = new Map<string, Record<string, number>>(
    UNGGAHANS.map((u, i) => [u.linkUpload, UNGGAHAN_METRICS[i] as Record<string, number>]),
  )
  let measured = 0
  for (const u of unggahanNow.unggahan) {
    const base = metricsByLink.get(u.linkUpload)
    if (!base || u.latestMetrics) continue
    const at48hAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
    const earlier = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.round(v * 0.7)]))
    await agentApi('POST', '/api/agent/unggahan-metrics/report', { id: u.id, metrics: earlier, measuredAt: at48hAgo })
    await agentApi('POST', '/api/agent/unggahan-metrics/report', { id: u.id, metrics: base })
    measured++
    console.log(`  + 2 snapshot metrik untuk ${u.linkUpload}`)
  }
  if (measured === 0) console.log('  ~ semua unggahan dummy sudah punya metrik, skip')

  // 11. Summary
  step('Ringkasan')
  const after = await api<{ contents: unknown[] }>('GET', '/api/contents')
  const afterAccounts = await api<{ accounts: unknown[] }>('GET', '/api/accounts')
  const afterProducts = await api<{ products: unknown[] }>('GET', '/api/products')
  const afterUnggahan = await api<{ unggahan: unknown[] }>('GET', '/api/unggahan')
  // Hermes + Sosmed now share ONE registry (ADR-0009) — one combined count.
  console.log(
    `  konten: ${after.contents.length} | produk: ${afterProducts.products.length} | akun: ${afterAccounts.accounts.length} | hunts: ${huntIds.length + 1} | unggahan: ${afterUnggahan.unggahan.length}`,
  )
  console.log(`\nSelesai ✅ Cek halaman Overview, Content, Produk, Uploaded, Hunting, Tracker, dan Akun di ${BASE_URL}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
