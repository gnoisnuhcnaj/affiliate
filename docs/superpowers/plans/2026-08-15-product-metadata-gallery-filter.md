# Product Metadata + Gallery Filter — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setiap foto di gallery punya metadata produk (nama produk, brand, PIC; date create otomatis) dan gallery punya filter (search nama produk, dropdown brand, dropdown PIC).

**Architecture:** 3 kolom baru di tabel `photos` (ALTER TABLE aman, tanpa recreate). API upload/PATCH menerima & memvalidasi metadata. Gallery UI client-side: uploader dengan 4 input per foto, grid dengan filter bar + dialog edit semua metadata. Payload agent diperluas dengan productName + brand.

**Tech Stack:** Next.js 15 (root-level), Drizzle ORM (PGlite lokal), shadcn/ui, Vitest. Branch: `main`.

## Global Constraints

- Lokasi: `/Users/janchunsiong/thread-posting`
- TypeScript strict, no `any`; UI copy Bahasa Indonesia
- Komponen UI wajib shadcn/ui native; filter client-side di GalleryGrid
- Data existing (2 foto) tetap aman; field baru default `''`
- 1 foto = 1 produk; date create = `uploadedAt` (otomatis)
- `pnpm test` + tsc + lint harus hijau di setiap task

---

### Task 1: Schema migration (3 kolom baru di photos)

**Files:**
- Modify: `db/schema.ts`
- Modify: `tests/schema.test.ts`
- Produces: migration baru di `drizzle/` (ALTER TABLE ADD COLUMN)

- [ ] **Step 1: Tulis test untuk kolom baru**

Tambahkan di `tests/schema.test.ts` (di dalam `describe('database schema', ...)`):

```ts
  it('photos carry product metadata (productName, brand, picName) with defaults', async () => {
    const db = await createTestDb()
    const photoId = nanoid()
    await db.insert(photos).values({ id: photoId, filename: 'm.jpg', affiliateLink: 'https://shopee.ee/m' })
    const row = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(row.productName).toBe('')
    expect(row.brand).toBe('')
    expect(row.picName).toBe('')

    await db
      .update(photos)
      .set({ productName: 'Yellow Dress', brand: 'Livou', picName: 'Andi' })
      .where(eq(photos.id, photoId))
    const updated = (await db.select().from(photos).where(eq(photos.id, photoId)))[0]
    expect(updated.productName).toBe('Yellow Dress')
    expect(updated.brand).toBe('Livou')
    expect(updated.picName).toBe('Andi')
  })
```

(Pastikan import `eq` sudah ada di file test tersebut.)

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/schema.test.ts`
Expected: FAIL — kolom `productName` belum ada di schema.

- [ ] **Step 3: Update `db/schema.ts`**

Tambahkan 3 kolom ke tabel `photos` (setelah `affiliateLink`). Schema sudah memakai `pgTable` (Postgres):

```ts
export const photos = pgTable('photos', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  affiliateLink: text('affiliate_link').notNull(),
  productName: text('product_name').notNull().default(''),
  brand: text('brand').notNull().default(''),
  picName: text('pic_name').notNull().default(''),
  uploadedAt: text('uploaded_at').notNull().$defaultFn(nowIso),
})
```

- [ ] **Step 4: Generate migration**

```bash
pnpm db:generate
```

Expected: migration baru berisi `ALTER TABLE photos ADD COLUMN ...` untuk ketiga kolom (bukan recreate tabel). BACA file migration-nya dan pastikan tidak ada DROP/CREATE TABLE photos.

- [ ] **Step 5: Jalankan test — pastikan lulus**

Run: `pnpm test`
Expected: semua PASS (migration auto-apply saat test via createTestDb).

- [ ] **Step 6: Verifikasi data existing tetap aman**

Start `pnpm dev`, lalu:

```bash
curl -s http://localhost:3000/api/photos | python3 -c "import json,sys; [print(p['filename'], '| productName:', repr(p.get('productName')), '| brand:', repr(p.get('brand')), '| picName:', repr(p.get('picName'))) for p in json.load(sys.stdin)['photos']]"
```

Expected: 2 foto existing muncul dengan `productName/brand/picName` = `''`. Stop dev server.

- [ ] **Step 7: Commit**

```bash
git add db/schema.ts drizzle/ tests/schema.test.ts
git commit -m "feat(db): add product metadata columns to photos (productName, brand, picName)"
```

---

### Task 2: API upload/PATCH dengan metadata + payload agent

**Files:**
- Modify: `app/api/photos/route.ts`
- Modify: `app/api/photos/[id]/route.ts`
- Modify: `lib/api-tasks.ts`, `tests/api-tasks.test.ts`
- Modify: `docs/hermes-agent-brief.md`

- [ ] **Step 1: Update `app/api/photos/route.ts`**

Tambahkan parsing & validasi metadata. Ganti bagian awal POST menjadi:

```ts
  const files = form.getAll('photos').filter((f): f is File => f instanceof File)
  const links = form.getAll('links').map((v) => String(v).trim())
  const productNames = form.getAll('productNames').map((v) => String(v).trim())
  const brands = form.getAll('brands').map((v) => String(v).trim())
  const pics = form.getAll('pics').map((v) => String(v).trim())
  if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })
  if (links.length !== files.length || links.some((l) => l.length === 0)) {
    return NextResponse.json({ error: 'Setiap foto wajib punya affiliate link' }, { status: 400 })
  }
  if (productNames.length !== files.length || productNames.some((v) => v.length === 0)) {
    return NextResponse.json({ error: 'Setiap foto wajib punya nama produk' }, { status: 400 })
  }
  if (brands.length !== files.length || brands.some((v) => v.length === 0)) {
    return NextResponse.json({ error: 'Setiap foto wajib punya brand' }, { status: 400 })
  }
  if (pics.length !== files.length || pics.some((v) => v.length === 0)) {
    return NextResponse.json({ error: 'Setiap foto wajib punya nama PIC' }, { status: 400 })
  }
```

Dan di loop insert, tambahkan field baru:

```ts
    await db.insert(photos).values({
      id,
      filename,
      affiliateLink: links[i],
      productName: productNames[i],
      brand: brands[i],
      picName: pics[i],
    })
    added.push({ id, filename, url: photoPublicUrl(filename), affiliateLink: links[i], productName: productNames[i], brand: brands[i], picName: pics[i] })
```

- [ ] **Step 2: Update `app/api/photos/[id]/route.ts` (PATCH)**

Ganti handler PATCH menjadi mendukung semua field:

```ts
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as {
    affiliateLink?: string
    productName?: string
    brand?: string
    picName?: string
  } | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const updates: Partial<typeof photos.$inferInsert> = {}
  if (body.affiliateLink !== undefined) updates.affiliateLink = body.affiliateLink.trim()
  if (body.productName !== undefined) updates.productName = body.productName.trim()
  if (body.brand !== undefined) updates.brand = body.brand.trim()
  if (body.picName !== undefined) updates.picName = body.picName.trim()
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Tidak ada field untuk diubah' }, { status: 400 })
  }
  const hasEmpty = Object.values(updates).some((v) => typeof v === 'string' && v.length === 0)
  if (hasEmpty) return NextResponse.json({ error: 'Field tidak boleh kosong' }, { status: 400 })

  const db = await getDb()
  const photo = (await db.select().from(photos).where(eq(photos.id, id)))[0]
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  await db.update(photos).set(updates).where(eq(photos.id, id))
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 3: Update `lib/api-tasks.ts` payload**

Perluas interface:

```ts
  photos: Array<{ url: string; affiliateLink: string; productName: string; brand: string }>
```

Di `buildPayload`, tambah kolom di select dan di map:

```ts
  const albumRows = await db
    .select({
      filename: photos.filename,
      affiliateLink: photos.affiliateLink,
      productName: photos.productName,
      brand: photos.brand,
      position: collectionPhotos.position,
    })
    ...

  return {
    ...
    photos: albumRows.map((p) => ({ url: photoPublicUrl(p.filename), affiliateLink: p.affiliateLink, productName: p.productName, brand: p.brand })),
    ...
  }
```

- [ ] **Step 4: Update `tests/api-tasks.test.ts`**

- Seed foto dengan `productName` + `brand` (contoh: `productName: 'Yellow Dress', brand: 'Livou'`).
- Tambah expectation di test payload: setiap item `photos[]` punya `productName` dan `brand` yang benar.

- [ ] **Step 5: Jalankan test**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm lint`
Expected: semua hijau.

- [ ] **Step 6: Update `docs/hermes-agent-brief.md`**

Di bagian instruksi caption, tambahkan: setiap foto punya `productName` dan `brand`; buat caption yang menyebut nama produk/brand secara natural (jangan copy-paste).

- [ ] **Step 7: Commit**

```bash
git add app/api/photos/route.ts app/api/photos/\[id\]/route.ts lib/api-tasks.ts tests/api-tasks.test.ts docs/hermes-agent-brief.md
git commit -m "feat(api): accept product metadata on upload/PATCH and include it in agent payload"
```

---

### Task 3: UI — uploader metadata + gallery grid dengan filter

**Files:**
- Modify: `components/gallery-uploader.tsx`
- Modify: `components/gallery-grid.tsx`

- [ ] **Step 1: Update `components/gallery-uploader.tsx`**

Perluas `PendingPhoto` dengan `productName`, `brand`, `picName` (default `''`). Tambah 3 input per foto di bawah input link. Validasi Simpan: semua 4 field (link, nama produk, brand, PIC) terisi. Saat submit, append `productNames`, `brands`, `pics` ke FormData.

Struktur per foto di panel pending: preview foto di kiri, lalu 4 input (Link affiliate, Nama produk, Brand, Nama PIC) di kanan.

```tsx
interface PendingPhoto {
  file: File
  previewUrl: string
  link: string
  productName: string
  brand: string
  picName: string
}
```

`allFilled`:

```tsx
const allFilled = pending.length > 0 && pending.every((p) =>
  p.link.trim() && p.productName.trim() && p.brand.trim() && p.picName.trim())
```

handleSubmit append:

```tsx
for (const p of pending) {
  form.append('photos', p.file)
  form.append('links', p.link.trim())
  form.append('productNames', p.productName.trim())
  form.append('brands', p.brand.trim())
  form.append('pics', p.picName.trim())
}
```

- [ ] **Step 2: Update `components/gallery-grid.tsx`**

Perluas interface `GalleryPhoto` dengan `productName`, `brand`, `picName`. Tambahkan:

a) **Filter state & derived options**:

```tsx
const [search, setSearch] = useState('')
const [brandFilter, setBrandFilter] = useState('all')
const [picFilter, setPicFilter] = useState('all')

const brandOptions = useMemo(
  () => [...new Set(initialPhotos.map((p) => p.brand).filter(Boolean))].sort(),
  [initialPhotos])
const picOptions = useMemo(
  () => [...new Set(initialPhotos.map((p) => p.picName).filter(Boolean))].sort(),
  [initialPhotos])

const filtered = useMemo(() => {
  const q = search.trim().toLowerCase()
  return initialPhotos.filter((p) => {
    const matchSearch = !q || p.productName.toLowerCase().includes(q)
    const matchBrand = brandFilter === 'all' || p.brand === brandFilter
    const matchPic = picFilter === 'all' || p.picName === picFilter
    return matchSearch && matchBrand && matchPic
  })
}, [initialPhotos, search, brandFilter, picFilter])
```

b) **Filter bar** (di atas grid) — pakai `Input` untuk search dan shadcn `Select` untuk brand & PIC, plus tombol Reset yang muncul saat ada filter aktif:

```tsx
const hasFilter = search.trim() !== '' || brandFilter !== 'all' || picFilter !== 'all'
```

Gunakan `Select`/`SelectTrigger`/`SelectValue`/`SelectContent`/`SelectItem` dari `@/components/ui/select` dengan opsi "Semua" (value `all`) + opsi dinamis.

c) **Kartu foto** menampilkan metadata: nama produk sebagai judul, `brand · PIC` sebagai subjudul (ganti overlay link lama). Grid render `filtered` (bukan `initialPhotos`). Tampilkan jumlah hasil: `{filtered.length} dari {initialPhotos.length} foto`. Jika `filtered` kosong tapi `initialPhotos` tidak, tampilkan pesan "Tidak ada foto yang cocok dengan filter."

d) **Dialog edit** menyimpan SEMUA field. Ganti state tunggal `link` menjadi state per field (`link`, `productName`, `brand`, `picName`), isi dari foto terpilih saat open, dan PATCH mengirim keempat field sekaligus.

- [ ] **Step 3: Jalankan verifikasi**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: semua hijau.

- [ ] **Step 4: Verifikasi UI manual (dev server)**

Start `pnpm dev`. Uji:
1. Upload foto baru dengan 4 field terisi → muncul di grid dengan metadata.
2. Coba upload dengan salah satu field kosong → tombol Simpan disabled.
3. Search nama produk, filter brand, filter PIC, kombinasi, dan reset.
4. Klik foto → dialog edit semua field → simpan → metadata ter-update.
5. Pastikan 2 foto lama (metadata `''`) tetap tampil dan bisa dilengkapi via dialog.

Stop dev server, bersihkan foto test yang dibuat (sisakan 2 foto user).

- [ ] **Step 5: Commit**

```bash
git add components/gallery-uploader.tsx components/gallery-grid.tsx
git commit -m "feat(gallery): product metadata inputs and brand/PIC/search filters"
```

---

### Task 4: E2E verification + final

**Files:** none (verification only)

- [ ] **Step 1: Verifikasi end-to-end penuh**

Start `pnpm dev`. Uji alur lengkap:
1. Upload foto dengan metadata via API curl (multipart dengan 4 field) → response berisi field baru.
2. PATCH edit metadata via API → ter-update.
3. Payload agent: buat album + isi foto, report hunt, `GET /api/agent/tasks` → `photos[]` berisi `productName` + `brand`.
4. Filter gallery berfungsi di UI.

Cleanup semua data test (sisakan 2 foto user + album Yellow Lucu).

- [ ] **Step 2: Final check**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: semua hijau.

- [ ] **Step 3: Commit bila ada perubahan tersisa**

```bash
git add -A
git commit -m "test: e2e verification for product metadata and gallery filters" --allow-empty
```

---

## Self-Review Notes (untuk pelaksana)

1. Urutan task: 1 (schema) → 2 (API+payload) → 3 (UI) → 4 (E2E). Setiap task commit terpisah.
2. Data existing (2 foto) punya metadata `''` — filter & dropdown harus menanganinya (filter(Boolean) di options, search pada string kosong tidak match query apa pun).
3. Migration harus ALTER TABLE ADD COLUMN (bukan recreate) — verifikasi isi file migration sebelum apply ke data production.
4. Jangan hapus/ubah data user saat E2E cleanup.
