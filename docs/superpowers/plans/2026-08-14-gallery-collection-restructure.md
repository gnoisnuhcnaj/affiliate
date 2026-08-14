# Gallery + Collection Restructure — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Foto menjadi entitas bebas di Gallery (masing-masing dengan Shopee affiliate link), collection menjadi album yang mengambil foto dari gallery, dan agent menerima link per foto — dengan tampilan foto rasio 4:5.

**Architecture:** Refactor inkremental 4 task agar setiap commit tetap build-hijau: (1) transisi schema — tambah kolom baru, kolom lama dibuat nullable, PLUS migrasi data untuk mempertahankan koleksi+foto user yang sudah ada; (2) fitur Gallery (API + UI); (3) switch semua konsumen (API collections, payload agent, UI koleksi) ke model album + hapus kolom lama; (4) update mock agent + dokumentasi + verifikasi akhir. DB berisi data user (1 koleksi, 1 foto) sehingga migrasi memakai strategi extract→clear→migrate→restore agar data tidak hilang.

**Tech Stack:** Next.js 15 (root-level layout), Drizzle ORM + better-sqlite3, shadcn/ui native, Vitest, pnpm. Branch: `main` (bekerja langsung di main — repo lokal single-user; buat branch fitur baru `feat/gallery-restructure`).

## Global Constraints

- Lokasi project: `/Users/janchunsiong/thread-posting`
- TypeScript strict, no `any`; UI copy Bahasa Indonesia; code & comments English
- Komponen UI wajib shadcn/ui native; custom hanya drag & drop (HTML5 events di plain div)
- Semua foto di gallery, album, dan picker ditampilkan rasio 4:5 (`aspect-[4/5]` + `object-cover`)
- Setiap foto gallery WAJIB punya affiliate link (`photos.affiliateLink` NOT NULL di bentuk final)
- Upload gallery = satu call multipart: field `photos` (multi-file) + field `links` sejajar index; jumlah & isi links wajib lengkap, jika tidak → 400
- Satu foto bisa masuk banyak collection; satu foto maksimal 1x per album (PK komposit `collection_photos`)
- Payload agent: `photos: [{url, affiliateLink}]` (urut posisi album) + `affiliateLink` top-level = link foto pertama (untuk `{link}` di caption)
- Hapus koleksi TIDAK menghapus foto fisik (foto milik gallery); hapus foto mengeluarkannya dari semua album (cascade join table)
- Internal routes tanpa auth; `/api/agent/*` tetap Bearer AGENT_API_KEY
- Commit messages conventional; setiap task berakhir dengan tsc clean + lint 0 errors + semua test passing
- **Data user harus dipertahankan**: DB berisi 1 koleksi user "Yellow Lucu" (id `0wc3cK-WhH8iNiIVGCnac`) + 1 foto (id `4wSPiLpzapU5mNXmkNQty`, file `V78Wuy36QxuUHNoWrQne-.jpg`). Migrasi memakai strategi extract→wipe→migrate→restore (Task 1). Cleanup data test di task mana pun TIDAK BOLEH menyentuh data user ini.

---

### Task 1: Schema Transition (kolom baru + join table, kolom lama nullable)

**Files:**
- Modify: `db/schema.ts`
- Modify: `tests/schema.test.ts`
- Produces: migration baru di `drizzle/`

**Interfaces:**
- Consumes: `createTestDb()` dari `tests/helpers/test-db.ts`
- Produces: tabel `photos` dengan kolom baru `affiliateLink` (NOT NULL, default `''` sementara), `uploadedAt`; `collectionId`/`position` menjadi NULLABLE; tabel baru `collectionPhotos` (PK komposit collectionId+photoId, cascade dua arah, `position` NOT NULL)

Tujuan task ini: semua shape baru tersedia di DB sementara kode lama tetap jalan (DB kosong, kolom lama nullable) — commit tetap hijau.

- [ ] **Step 1: Tulis failing tests untuk shape baru**

Tambahkan dua test baru di `tests/schema.test.ts` (setelah test yang ada), dan update import menjadi:

```ts
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { collectionPhotos, collections, photos } from '@/db/schema'
```

Test baru:

```ts
  it('supports the gallery model: affiliateLink, uploadedAt, multi-album join', async () => {
    const db = createTestDb()
    const photoId = nanoid()
    await db.insert(photos).values({ id: photoId, filename: 'g.jpg', affiliateLink: 'https://shopee.ee/x' })
    const colA = nanoid()
    const colB = nanoid()
    await db.insert(collections).values([
      { id: colA, name: 'Album A', captionTemplate: 't', affiliateLink: 'https://x' },
      { id: colB, name: 'Album B', captionTemplate: 't', affiliateLink: 'https://x' },
    ])
    await db.insert(collectionPhotos).values([
      { collectionId: colA, photoId, position: 0 },
      { collectionId: colB, photoId, position: 0 },
    ])
    expect(await db.select().from(collectionPhotos)).toHaveLength(2)
    const photoRows = await db.select().from(photos)
    expect(photoRows[0].affiliateLink).toBe('https://shopee.ee/x')
    expect(photoRows[0].uploadedAt).toBeTruthy()
  })

  it('cascades album entries when a collection is deleted, keeping gallery photos', async () => {
    const db = createTestDb()
    const colId = nanoid()
    const photoId = nanoid()
    await db.insert(collections).values({ id: colId, name: 'Album', captionTemplate: 't', affiliateLink: 'https://x' })
    await db.insert(photos).values({ id: photoId, filename: 'g.jpg', affiliateLink: 'https://shopee.ee/x' })
    await db.insert(collectionPhotos).values({ collectionId: colId, photoId, position: 0 })

    await db.delete(collections).where(eq(collections.id, colId))

    expect(await db.select().from(collectionPhotos)).toHaveLength(0)
    expect(await db.select().from(photos)).toHaveLength(1) // gallery photo survives
  })
```

(Catatan: `affiliateLink` pada insert `collections` masih ada — kolom itu baru dihapus di Task 3.)

- [ ] **Step 2: Jalankan test — pastikan gagal**

Run: `pnpm test tests/schema.test.ts`
Expected: FAIL — `collectionPhotos` belum ada di schema (import error).

- [ ] **Step 3: Update `db/schema.ts`**

Ganti tabel `photos` menjadi:

```ts
export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(),
  // Transitional: legacy columns, nullable during gallery migration (dropped in a later migration)
  collectionId: text('collection_id').references(() => collections.id, { onDelete: 'cascade' }),
  position: integer('position'),
  filename: text('filename').notNull(),
  affiliateLink: text('affiliate_link').notNull().default(''),
  uploadedAt: text('uploaded_at').notNull().$defaultFn(nowIso),
})
```

Tambahkan tabel baru (setelah tabel `photos`):

```ts
export const collectionPhotos = sqliteTable(
  'collection_photos',
  {
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [primaryKey({ columns: [table.collectionId, table.photoId] })],
)
```

Update baris import menjadi:

```ts
import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core'
```

- [ ] **Step 4: Backup data user + wipe baris lama**

DB berisi data user (1 koleksi "Yellow Lucu" + 1 foto). Menambah kolom `uploadedAt` NOT NULL tanpa default SQL akan membuat recreate tabel gagal menyalin baris lama. Maka extract dulu ke JSON, wipe baris, migrate di tabel kosong, lalu restore.

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database('./data/app.db');
const cols = db.prepare('SELECT * FROM collections').all();
const phs = db.prepare('SELECT * FROM photos').all();
require('fs').writeFileSync('/tmp/gallery-backup.json', JSON.stringify({ collections: cols, photos: phs }, null, 2));
db.prepare('DELETE FROM photos').run();
db.prepare('DELETE FROM collections').run();
console.log('extracted', cols.length, 'collections,', phs.length, 'photos; rows wiped; backup /tmp/gallery-backup.json');
"
```

Expected: output `extracted 1 collections, 1 photos; rows wiped; backup ...`. File foto fisik (`photos/V78Wuy36QxuUHNoWrQne-.jpg`) TIDAK disentuh.

- [ ] **Step 5: Generate & apply migration (tabel kosong)**

```bash
pnpm db:generate
pnpm db:migrate
```

Expected: migration baru muncul di `drizzle/` (recreate `photos` dengan kolom baru + create `collection_photos`); migrate sukses (tabel kosong, tidak ada pelanggaran NOT NULL).

- [ ] **Step 6: Restore data user ke skema baru**

```bash
node -e "
const Database = require('better-sqlite3');
const db = new Database('./data/app.db');
const backup = JSON.parse(require('fs').readFileSync('/tmp/gallery-backup.json', 'utf8'));
for (const c of backup.collections) {
  db.prepare('INSERT INTO collections (id, name, caption_template, affiliate_link, status, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(c.id, c.name, c.caption_template, c.affiliate_link, c.status, c.notes, c.created_at, c.updated_at);
}
for (const p of backup.photos) {
  const coll = backup.collections.find(c => c.id === p.collection_id);
  const link = coll ? coll.affiliate_link : '';
  db.prepare('INSERT INTO photos (id, filename, affiliate_link, uploaded_at, collection_id, position) VALUES (?, ?, ?, ?, ?, ?)')
    .run(p.id, p.filename, link, new Date().toISOString(), p.collection_id, p.position);
  if (coll) {
    db.prepare('INSERT INTO collection_photos (collection_id, photo_id, position) VALUES (?, ?, ?)')
      .run(coll.id, p.id, p.position);
  }
}
console.log('restored', backup.collections.length, 'collections,', backup.photos.length, 'photos + join entries');
"
```

Expected: `restored 1 collections, 1 photos + join entries`. Koleksi user "Yellow Lucu" kembali ada, fotonya kini punya `affiliateLink = 'abcded'` (link lama koleksinya) dan masuk albumnya via `collection_photos`.

- [ ] **Step 7: Jalankan test — pastikan lulus**

Run: `pnpm test`
Expected: semua PASS (schema tests baru + semua test lama — kode lama tetap jalan karena kolom lama masih ada dan nullable).

- [ ] **Step 8: Verifikasi tsc & lint**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: keduanya bersih (0 errors; warning lama yang sudah ada boleh tetap).

- [ ] **Step 9: Commit**

```bash
git add db/schema.ts drizzle/ tests/schema.test.ts
git commit -m "feat(schema): add gallery fields and collection_photos join table (transitional, data preserved)"
```

- [ ] **Step 5: Jalankan test — pastikan lulus**

Run: `pnpm test`
Expected: semua PASS (schema tests baru + semua test lama — kode lama tetap jalan karena kolom lama masih ada dan nullable).

- [ ] **Step 6: Verifikasi tsc & lint**

Run: `pnpm exec tsc --noEmit && pnpm lint`
Expected: keduanya bersih (0 errors; warning lama yang sudah ada boleh tetap).

- [ ] **Step 7: Commit**

```bash
git add db/schema.ts drizzle/ tests/schema.test.ts
git commit -m "feat(schema): add gallery fields and collection_photos join table (transitional)"
```

---

### Task 2: Gallery Feature (API + halaman + komponen + sidebar)

**Files:**
- Create: `app/api/photos/route.ts`, `app/gallery/page.tsx`, `components/gallery-uploader.tsx`, `components/gallery-grid.tsx`
- Replace: `app/api/photos/[id]/route.ts` (dulu: hapus foto dari koleksi → sekarang: PATCH link + DELETE foto gallery)
- Modify: `components/app-sidebar.tsx`

**Interfaces:**
- Consumes: `photos` schema baru (Task 1), `validatePhoto`/`savePhoto`/`deletePhotoFile` dari `@/lib/photos`
- Produces:
  - `GET /api/photos` → `{photos: [{id, filename, affiliateLink, uploadedAt, collectionId, position}]}` urut terbaru
  - `POST /api/photos` multipart `photos` + `links` (sejajar) → `{added: [{id, filename, url, affiliateLink}], errors: string[]}`; 400 jika jumlah links ≠ jumlah file atau ada link kosong; 400 jika tanpa file
  - `PATCH /api/photos/:id` body `{affiliateLink}` → `{ok}`; 400 link kosong; 404 tidak ada
  - `DELETE /api/photos/:id` → hapus file + row (join table cascade) → `{ok}`; 404 tidak ada
  - Halaman `/gallery` + item sidebar "Gallery"

- [ ] **Step 1: Tulis `app/api/photos/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { desc } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { photos } from '@/db/schema'
import { savePhoto, validatePhoto } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function GET() {
  const all = await db.select().from(photos).orderBy(desc(photos.uploadedAt))
  return NextResponse.json({ photos: all })
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Body harus multipart form' }, { status: 400 })
  const files = form.getAll('photos').filter((f): f is File => f instanceof File)
  const links = form.getAll('links').map((v) => String(v).trim())
  if (files.length === 0) return NextResponse.json({ error: 'Tidak ada file foto' }, { status: 400 })
  if (links.length !== files.length || links.some((l) => l.length === 0)) {
    return NextResponse.json({ error: 'Setiap foto wajib punya affiliate link' }, { status: 400 })
  }

  const added: Array<{ id: string; filename: string; url: string; affiliateLink: string }> = []
  const errors: string[] = []
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const validationError = validatePhoto(file.type, file.size)
    if (validationError) {
      errors.push(`${file.name}: ${validationError}`)
      continue
    }
    const buffer = new Uint8Array(await file.arrayBuffer())
    const filename = savePhoto(buffer, file.type)
    const id = nanoid()
    await db.insert(photos).values({ id, filename, affiliateLink: links[i] })
    added.push({ id, filename, url: `/photos/${filename}`, affiliateLink: links[i] })
  }
  return NextResponse.json({ added, errors })
}
```

- [ ] **Step 2: Ganti `app/api/photos/[id]/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { photos } from '@/db/schema'
import { deletePhotoFile } from '@/lib/photos'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { affiliateLink?: string } | null
  const link = body?.affiliateLink?.trim()
  if (!link) return NextResponse.json({ error: 'Affiliate link wajib diisi' }, { status: 400 })
  const photo = await db.select().from(photos).where(eq(photos.id, id)).get()
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  await db.update(photos).set({ affiliateLink: link }).where(eq(photos.id, id))
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const photo = await db.select().from(photos).where(eq(photos.id, id)).get()
  if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan' }, { status: 404 })
  deletePhotoFile(photo.filename)
  await db.delete(photos).where(eq(photos.id, id)) // collection_photos rows cascade
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 3: Tulis `components/gallery-uploader.tsx`**

```tsx
'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface PendingPhoto {
  file: File
  previewUrl: string
  link: string
}

export function GalleryUploader() {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<PendingPhoto[]>([])
  const [saving, setSaving] = useState(false)

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const next: PendingPhoto[] = []
    for (const file of Array.from(files)) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        toast.error(`${file.name}: format harus JPG, PNG, atau WebP`)
        continue
      }
      next.push({ file, previewUrl: URL.createObjectURL(file), link: '' })
    }
    if (next.length > 0) setPending((prev) => [...prev, ...next])
    if (inputRef.current) inputRef.current.value = ''
  }

  const allLinksFilled = pending.length > 0 && pending.every((p) => p.link.trim().length > 0)

  const handleSubmit = async () => {
    setSaving(true)
    try {
      const form = new FormData()
      for (const p of pending) {
        form.append('photos', p.file)
        form.append('links', p.link.trim())
      }
      const res = await fetch('/api/photos', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Upload gagal')
        return
      }
      if (data.added?.length > 0) toast.success(`${data.added.length} foto masuk gallery`)
      for (const error of data.errors ?? []) toast.error(error)
      pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
      setPending([])
      router.refresh()
    } catch {
      toast.error('Upload gagal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex w-full flex-col items-end gap-3">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={saving}>
        Upload Foto
      </Button>

      {pending.length > 0 && (
        <div className="w-full max-w-lg rounded-lg border bg-card p-4">
          <p className="mb-3 text-sm font-medium">Isi affiliate link untuk tiap foto:</p>
          <div className="flex flex-col gap-3">
            {pending.map((p, index) => (
              <div key={p.previewUrl} className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.previewUrl} alt={`Preview ${index + 1}`} className="h-16 w-[51px] shrink-0 rounded object-cover" />
                <div className="flex flex-1 flex-col gap-1">
                  <Label htmlFor={`link-${index}`} className="text-xs text-muted-foreground">
                    Link foto {index + 1}
                  </Label>
                  <Input
                    id={`link-${index}`}
                    value={p.link}
                    onChange={(e) =>
                      setPending((prev) => prev.map((item, i) => (i === index ? { ...item, link: e.target.value } : item)))
                    }
                    placeholder="https://shopee.ee/..."
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                pending.forEach((p) => URL.revokeObjectURL(p.previewUrl))
                setPending([])
              }}
              disabled={saving}
            >
              Batal
            </Button>
            <Button onClick={handleSubmit} disabled={saving || !allLinksFilled}>
              {saving ? 'Menyimpan...' : `Simpan ${pending.length} Foto`}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Tulis `components/gallery-grid.tsx`**

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface GalleryPhoto {
  id: string
  filename: string
  affiliateLink: string
  uploadedAt: string
}

export function GalleryGrid({ initialPhotos }: { initialPhotos: GalleryPhoto[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<GalleryPhoto | null>(null)
  const [link, setLink] = useState('')
  const [saving, setSaving] = useState(false)

  const openPhoto = (photo: GalleryPhoto) => {
    setSelected(photo)
    setLink(photo.affiliateLink)
  }

  const saveLink = async () => {
    if (!selected) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${selected.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ affiliateLink: link }),
      })
      if (!res.ok) {
        toast.error('Gagal menyimpan link')
        return
      }
      toast.success('Link disimpan')
      setSelected(null)
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan link')
    } finally {
      setSaving(false)
    }
  }

  const deletePhoto = async () => {
    if (!selected) return
    if (!confirm('Hapus foto ini dari gallery dan semua album?')) return
    setSaving(true)
    try {
      const res = await fetch(`/api/photos/${selected.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus foto')
        return
      }
      toast.success('Foto dihapus')
      setSelected(null)
      router.refresh()
    } catch {
      toast.error('Gagal menghapus foto')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {initialPhotos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => openPhoto(photo)}
            className="group relative overflow-hidden rounded-lg border bg-card text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/photos/${photo.filename}`} alt="Foto produk" className="aspect-[4/5] w-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 px-2 py-1 text-xs text-muted-foreground">
              {photo.affiliateLink.replace(/^https?:\/\//, '')}
            </span>
          </button>
        ))}
      </div>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Detail Foto</DialogTitle>
            <DialogDescription>Edit affiliate link atau hapus foto dari gallery.</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="flex flex-col gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/photos/${selected.filename}`}
                alt="Foto produk"
                className="mx-auto aspect-[4/5] max-h-80 rounded-lg object-cover"
              />
              <div className="flex flex-col gap-2">
                <Label htmlFor="photo-link">Affiliate link</Label>
                <Input id="photo-link" value={link} onChange={(e) => setLink(e.target.value)} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="destructive" onClick={deletePhoto} disabled={saving}>
              Hapus
            </Button>
            <Button onClick={saveLink} disabled={saving || !link.trim()}>
              {saving ? 'Menyimpan...' : 'Simpan Link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
```

- [ ] **Step 5: Tulis `app/gallery/page.tsx`**

```tsx
import { desc } from 'drizzle-orm'
import { GalleryGrid } from '@/components/gallery-grid'
import { GalleryUploader } from '@/components/gallery-uploader'
import { db } from '@/db'
import { photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function GalleryPage() {
  const allPhotos = await db.select().from(photos).orderBy(desc(photos.uploadedAt))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Gallery</h2>
          <p className="text-sm text-muted-foreground">Semua foto produk beserta link affiliate masing-masing.</p>
        </div>
        <GalleryUploader />
      </div>

      {allPhotos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada foto. Upload foto pertama beserta link affiliate-nya.</p>
      ) : (
        <GalleryGrid initialPhotos={allPhotos} />
      )}
    </div>
  )
}
```

- [ ] **Step 6: Tambah item sidebar**

Di `components/app-sidebar.tsx`, ganti `NAV_ITEMS` menjadi:

```ts
const NAV_ITEMS = [
  { href: '/', label: 'Overview' },
  { href: '/gallery', label: 'Gallery' },
  { href: '/collections', label: 'Koleksi' },
  { href: '/tracker', label: 'Posting Tracker' },
  { href: '/hunting', label: 'Viral Hunting' },
  { href: '/accounts', label: 'Akun Hermes' },
]
```

- [ ] **Step 7: Verifikasi manual API (curl)**

Buat 2 file test kecil:

```bash
printf '\x89PNG\r\n\x1a\n' > /tmp/g1.png && cp /tmp/g1.png /tmp/g2.png
```

Jalankan `pnpm dev` (background), lalu:

```bash
# Upload 2 foto + 2 link (sejajar)
curl -s -X POST http://localhost:3000/api/photos -F 'photos=@/tmp/g1.png' -F 'links=https://shopee.ee/1' -F 'photos=@/tmp/g2.png' -F 'links=https://shopee.ee/2'
# Expected: {"added":[{...2 item...}],"errors":[]}

# Jumlah links tidak match → 400
curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3000/api/photos -F 'photos=@/tmp/g1.png'
# Expected: 400

# List
curl -s http://localhost:3000/api/photos | head -c 300
# Expected: {"photos":[...]} urut terbaru, berisi affiliateLink

# PATCH link (pakai id dari hasil upload)
curl -s -X PATCH http://localhost:3000/api/photos/<id> -H 'content-type: application/json' -d '{"affiliateLink":"https://shopee.ee/diedit"}'
# Expected: {"ok":true}

# DELETE
curl -s -X DELETE http://localhost:3000/api/photos/<id>
# Expected: {"ok":true}; ulangi → 404
```

Buka `http://localhost:3000/gallery` di browser: sidebar punya item Gallery; upload 2 foto nyata lewat UI (isi link masing-masing), pastikan muncul di grid 4:5 dengan label link; klik foto → dialog edit/hapus berfungsi. Hapus semua foto test dari UI, pastikan folder `photos/` kosong kembali. Stop dev server.

- [ ] **Step 8: Verifikasi tsc/lint/test + commit**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: semuanya bersih/lulus.

```bash
git add app/api/photos app/gallery components/gallery-uploader.tsx components/gallery-grid.tsx components/app-sidebar.tsx
git commit -m "feat: add gallery with per-photo affiliate links (API, page, uploader, 4:5 grid)"
```

### Task 3: Switch All Consumers to Album Model + Drop Legacy Columns

**Files:**
- Modify: `db/schema.ts`, `lib/api-tasks.ts`, `app/api/collections/route.ts`, `app/api/collections/[id]/route.ts`, `app/api/collections/[id]/photos/route.ts`
- Create: `app/api/collections/[id]/photos/[photoId]/route.ts`, `components/gallery-picker.tsx`
- Replace: `components/photo-grid.tsx` (album shape), `app/collections/[id]/page.tsx`
- Modify: `components/new-collection-dialog.tsx`, `components/collection-settings.tsx`, `components/app-sidebar.tsx` (tidak berubah)
- Delete: `components/photo-uploader.tsx`
- Modify tests: `tests/schema.test.ts`, `tests/api-tasks.test.ts`, `tests/api-postings.test.ts`, `tests/api-hunts.test.ts`, `tests/task-generation.test.ts`

**Interfaces:**
- Consumes: gallery API (Task 2), `generateTasks` (tidak berubah)
- Produces:
  - `AgentTaskPayload` baru: `{taskId, postUrl, authorUsername, photos: [{url, affiliateLink}], captionTemplate, affiliateLink (link foto pertama), accountUsername}`
  - Collections API tanpa link; album photos API: `POST {photoIds}` → `{added, skipped}`; `PATCH {photos:[{photoId,position}]}`; `DELETE .../photos/:photoId` keluarkan dari album
  - UI koleksi: picker dari gallery + reorder + keluarkan foto; dialog buat album tanpa link; settings tanpa link

Catatan penting: task ini mengubah banyak file sekaligus; commit dilakukan di akhir setelah SEMUA verifikasi hijau. Jangan commit di tengah.

#### A. Schema final

- [ ] **Step 1: Update `db/schema.ts` ke bentuk final**

Tabel `collections` — hapus `affiliateLink`:

```ts
export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  captionTemplate: text('caption_template').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'paused'
  notes: text('notes'),
  createdAt: text('created_at').notNull().$defaultFn(nowIso),
  updatedAt: text('updated_at').notNull().$defaultFn(nowIso),
})
```

Tabel `photos` — buang kolom legacy, `affiliateLink` NOT NULL tanpa default:

```ts
export const photos = sqliteTable('photos', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  affiliateLink: text('affiliate_link').notNull(),
  uploadedAt: text('uploaded_at').notNull().$defaultFn(nowIso),
})
```

(`collectionPhotos` tetap seperti Task 1.)

- [ ] **Step 2: Generate & apply migration**

```bash
pnpm db:generate
pnpm db:migrate
```

Expected: migration baru (recreate `photos` final, recreate `collections` tanpa `affiliate_link`); DB tetap kosong & migrate sukses.

#### B. Agent payload baru

- [ ] **Step 3: Update `tests/api-tasks.test.ts`**

Update import (tambah `collectionPhotos`) dan ganti `seedBase` menjadi:

```ts
async function seedBase(db: TestDb) {
  const collectionId = nanoid()
  await db.insert(collections).values({
    id: collectionId,
    name: 'Outfit A',
    captionTemplate: 'Nice! {link}',
  })
  const photoA = nanoid()
  const photoB = nanoid()
  await db.insert(photos).values([
    { id: photoB, filename: 'b.jpg', affiliateLink: 'https://shopee.ee/b' },
    { id: photoA, filename: 'a.jpg', affiliateLink: 'https://shopee.ee/a' },
  ])
  await db.insert(collectionPhotos).values([
    { collectionId, photoId: photoA, position: 0 },
    { collectionId, photoId: photoB, position: 1 },
  ])
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 2 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId })
  return { collectionId, accountId, huntId, taskId }
}
```

Ganti assertions payload pada test pertama ("assigns a pending task...") menjadi:

```ts
    expect(result[0].photos).toEqual([
      { url: 'http://localhost:3000/photos/a.jpg', affiliateLink: 'https://shopee.ee/a' },
      { url: 'http://localhost:3000/photos/b.jpg', affiliateLink: 'https://shopee.ee/b' },
    ])
    expect(result[0].affiliateLink).toBe('https://shopee.ee/a') // link foto pertama untuk caption
    expect(result[0].accountUsername).toBe('agent.one')
```

(Hapus assertions `photoUrls` lama. Test lain di file ini tidak menyentuh bentuk foto.)

- [ ] **Step 4: Update `lib/api-tasks.ts`**

Ganti interface payload:

```ts
export interface AgentTaskPayload {
  taskId: string
  postUrl: string
  authorUsername: string
  photos: Array<{ url: string; affiliateLink: string }>
  captionTemplate: string
  affiliateLink: string
  accountUsername: string
}
```

Ganti body `buildPayload` (dari baris query photo sampai return) menjadi:

```ts
  const albumRows = await db
    .select({
      filename: photos.filename,
      affiliateLink: photos.affiliateLink,
      position: collectionPhotos.position,
    })
    .from(collectionPhotos)
    .innerJoin(photos, eq(collectionPhotos.photoId, photos.id))
    .where(eq(collectionPhotos.collectionId, collectionId))
    .orderBy(asc(collectionPhotos.position))

  return {
    taskId,
    postUrl: hunt.postUrl,
    authorUsername: hunt.authorUsername,
    photos: albumRows.map((p) => ({ url: `${baseUrl}/photos/${p.filename}`, affiliateLink: p.affiliateLink })),
    captionTemplate: collection.captionTemplate,
    affiliateLink: albumRows[0]?.affiliateLink ?? '',
    accountUsername: account.username,
  }
```

Tambahkan `collectionPhotos` pada import dari `@/db/schema`.

#### C. Collections API

- [ ] **Step 5: Ganti `app/api/collections/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { asc, desc, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '@/db'
import { collectionPhotos, collections, postings } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function GET() {
  const all = await db.select().from(collections).orderBy(desc(collections.createdAt))
  const joinRows = await db.select().from(collectionPhotos).orderBy(asc(collectionPhotos.position))
  const countRows = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const countByCollection = new Map(countRows.map((r) => [r.collectionId, Number(r.count)]))

  const result = all.map((c) => {
    const album = joinRows.filter((j) => j.collectionId === c.id)
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      createdAt: c.createdAt,
      photoCount: album.length,
      thumbnailPhotoId: album[0]?.photoId ?? null,
      postingsCount: countByCollection.get(c.id) ?? 0,
    }
  })
  return NextResponse.json({ collections: result })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    name?: string
    captionTemplate?: string
    notes?: string
  } | null
  if (!body?.name?.trim() || !body.captionTemplate?.trim()) {
    return NextResponse.json({ error: 'Nama dan caption template wajib diisi' }, { status: 400 })
  }
  const id = nanoid()
  await db.insert(collections).values({
    id,
    name: body.name.trim(),
    captionTemplate: body.captionTemplate.trim(),
    notes: body.notes ?? null,
  })
  return NextResponse.json({ id })
}
```

Catatan: halaman `/collections` butuh filename thumbnail — halaman itu query foto sendiri (Step 10); API tetap menyediakan `thumbnailPhotoId` agar konsisten bila dipakai program lain.

- [ ] **Step 6: Ganti `app/api/collections/[id]/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { collectionPhotos, collections, photos, postings, tasks } from '@/db/schema'
import { generateTasks } from '@/lib/task-generation'

export const dynamic = 'force-dynamic'

type PatchBody = {
  name?: string
  captionTemplate?: string
  status?: 'active' | 'paused'
  notes?: string
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })
  const albumRows = await db
    .select({
      photoId: collectionPhotos.photoId,
      position: collectionPhotos.position,
      filename: photos.filename,
      affiliateLink: photos.affiliateLink,
    })
    .from(collectionPhotos)
    .innerJoin(photos, eq(collectionPhotos.photoId, photos.id))
    .where(eq(collectionPhotos.collectionId, id))
    .orderBy(asc(collectionPhotos.position))
  return NextResponse.json({ collection, photos: albumRows })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as PatchBody | null
  if (!body) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })

  const existing = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!existing) return NextResponse.json({ error: 'Koleksi tidak ditemukan' }, { status: 404 })

  const updates: Partial<typeof collections.$inferInsert> = { updatedAt: new Date().toISOString() }
  if (body.name !== undefined) updates.name = body.name
  if (body.captionTemplate !== undefined) updates.captionTemplate = body.captionTemplate
  if (body.status !== undefined) updates.status = body.status
  if (body.notes !== undefined) updates.notes = body.notes

  await db.update(collections).set(updates).where(eq(collections.id, id))

  // A newly activated collection may unlock pending tasks for new hunts
  if (body.status === 'active' && existing.status !== 'active') {
    await generateTasks(db)
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  // Gallery photos stay (join rows cascade); remove dependent history first (FK enforcement is ON).
  await db.delete(postings).where(eq(postings.collectionId, id))
  await db.delete(tasks).where(eq(tasks.collectionId, id))
  await db.delete(collections).where(eq(collections.id, id))
  return NextResponse.json({ ok: true })
}
```

(Import `deletePhotoFile` dihapus — foto tidak lagi dibuang saat hapus album.)

- [ ] **Step 7: Ganti `app/api/collections/[id]/photos/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { collectionPhotos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { photoIds?: string[] } | null
  if (!body?.photoIds || body.photoIds.length === 0) {
    return NextResponse.json({ error: 'Pilih minimal satu foto' }, { status: 400 })
  }
  const existing = await db.select().from(collectionPhotos).where(eq(collectionPhotos.collectionId, id))
  const existingPhotoIds = new Set(existing.map((e) => e.photoId))
  let nextPosition = existing.length === 0 ? 0 : Math.max(...existing.map((e) => e.position)) + 1

  let added = 0
  let skipped = 0
  for (const photoId of body.photoIds) {
    if (existingPhotoIds.has(photoId)) {
      skipped += 1
      continue
    }
    await db.insert(collectionPhotos).values({ collectionId: id, photoId, position: nextPosition })
    nextPosition += 1
    added += 1
  }
  return NextResponse.json({ added, skipped })
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => null)) as { photos?: Array<{ photoId: string; position: number }> } | null
  if (!body?.photos) return NextResponse.json({ error: 'Body tidak valid' }, { status: 400 })
  for (const item of body.photos) {
    await db
      .update(collectionPhotos)
      .set({ position: item.position })
      .where(and(eq(collectionPhotos.photoId, item.photoId), eq(collectionPhotos.collectionId, id)))
  }
  return NextResponse.json({ ok: true })
}
```

- [ ] **Step 8: Buat `app/api/collections/[id]/photos/[photoId]/route.ts`**

```ts
import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { collectionPhotos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params
  await db.delete(collectionPhotos).where(and(eq(collectionPhotos.collectionId, id), eq(collectionPhotos.photoId, photoId)))
  return NextResponse.json({ ok: true })
}
```

#### D. Update seed test lain

- [ ] **Step 9: Bersihkan field lama dari semua insert di test**

Di file-file berikut, buang field `affiliateLink` dari setiap `db.insert(collections).values(...)` (kolomnya sudah tidak ada):
- `tests/schema.test.ts` — test original "insert & select collection with photos" (nilai `'https://shopee.ee/abc'`), test gallery-model (2 insert `'https://x'`), dan test cascade (1 insert `'https://x'`)
- `tests/api-postings.test.ts` (`seedAssignedTask`)
- `tests/api-hunts.test.ts` (`seedCollection`)
- `tests/task-generation.test.ts` (`seedCollection`)

Dan di test original `tests/schema.test.ts` tersebut, ganti insert photos lama:

```ts
await db.insert(photos).values({ id: nanoid(), collectionId: colId, filename: 'a.jpg', position: 0 })
```

menjadi bentuk gallery + album:

```ts
const photoId = nanoid()
await db.insert(photos).values({ id: photoId, filename: 'a.jpg', affiliateLink: 'https://shopee.ee/abc' })
await db.insert(collectionPhotos).values({ collectionId: colId, photoId, position: 0 })
```

(import `collectionPhotos` sudah ditambahkan di Task 1 Step 1.)

Jangan ubah hal lain di file-file tersebut.

#### E. UI

- [ ] **Step 10: Update `components/new-collection-dialog.tsx`**

Buang state `affiliateLink`, field "Affiliate link" (Label+Input), dan validasi `!affiliateLink.trim()` di tombol Simpan. Body POST menjadi `{ name, captionTemplate, notes }`.

- [ ] **Step 11: Update `components/collection-settings.tsx`**

Buang `affiliateLink` dari interface `CollectionValues`, state, field input, dan body patch. Simpan Perubahan mengirim `{ name, captionTemplate, notes }`.

- [ ] **Step 12: Ganti `components/photo-grid.tsx` (album shape)**

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

export interface AlbumPhoto {
  photoId: string
  filename: string
  affiliateLink: string
  position: number
}

export function PhotoGrid({ collectionId, initialPhotos }: { collectionId: string; initialPhotos: AlbumPhoto[] }) {
  const router = useRouter()
  const [items, setItems] = useState(() => [...initialPhotos].sort((a, b) => a.position - b.position))
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [savingOrder, setSavingOrder] = useState(false)

  const persistOrder = async (ordered: AlbumPhoto[]) => {
    setSavingOrder(true)
    try {
      const res = await fetch(`/api/collections/${collectionId}/photos`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photos: ordered.map((p, i) => ({ photoId: p.photoId, position: i })) }),
      })
      if (!res.ok) toast.error('Gagal menyimpan urutan')
    } catch {
      toast.error('Gagal menyimpan urutan')
    } finally {
      setSavingOrder(false)
    }
  }

  const handleDrop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) return
    const next = [...items]
    const [moved] = next.splice(dragIndex, 1)
    next.splice(targetIndex, 0, moved)
    setItems(next)
    setDragIndex(null)
    persistOrder(next)
  }

  const removeFromAlbum = async (photoId: string) => {
    try {
      const res = await fetch(`/api/collections/${collectionId}/photos/${photoId}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal mengeluarkan foto')
        return
      }
      setItems((prev) => prev.filter((p) => p.photoId !== photoId))
      toast.success('Foto dikeluarkan dari album')
    } catch {
      toast.error('Gagal mengeluarkan foto')
    }
  }

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Album kosong. Tambahkan foto dari Gallery.</p>
  }

  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">
        Drag untuk mengatur urutan carousel{savingOrder ? ' · menyimpan...' : ''}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {items.map((photo, index) => (
          <div
            key={photo.photoId}
            draggable
            onDragStart={() => setDragIndex(index)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(index)}
            className="group relative cursor-grab rounded-lg border bg-card p-1 active:cursor-grabbing"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/photos/${photo.filename}`} alt={`Foto ${index + 1}`} className="aspect-[4/5] w-full rounded-md object-cover" />
            <span className="absolute left-2 top-2 rounded bg-background/80 px-1.5 text-xs font-medium">{index + 1}</span>
            <Button
              variant="destructive"
              size="sm"
              className="absolute bottom-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              onClick={() => removeFromAlbum(photo.photoId)}
            >
              Keluarkan
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 13: Buat `components/gallery-picker.tsx`**

```tsx
'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export interface PickerPhoto {
  id: string
  filename: string
  affiliateLink: string
}

export function GalleryPicker({
  collectionId,
  allPhotos,
  alreadyInAlbum,
}: {
  collectionId: string
  allPhotos: PickerPhoto[]
  alreadyInAlbum: string[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const inAlbum = new Set(alreadyInAlbum)
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allPhotos.filter((p) => !inAlbum.has(p.id) && (q === '' || p.affiliateLink.toLowerCase().includes(q)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allPhotos, search, alreadyInAlbum])

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleAdd = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/collections/${collectionId}/photos`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photoIds: selected }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menambahkan foto')
        return
      }
      toast.success(`${data.added} foto ditambahkan ke album`)
      setOpen(false)
      setSelected([])
      setSearch('')
      router.refresh()
    } catch {
      toast.error('Gagal menambahkan foto')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>+ Tambah dari Gallery</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tambah dari Gallery</DialogTitle>
          <DialogDescription>Pilih foto yang sudah ada di gallery untuk masuk album ini.</DialogDescription>
        </DialogHeader>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari berdasarkan link..." />
        {visible.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Tidak ada foto yang cocok{inAlbum.size > 0 ? ' (foto yang sudah ada di album tidak ditampilkan)' : ''}.
          </p>
        ) : (
          <div className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {visible.map((photo) => {
              const checked = selected.includes(photo.id)
              return (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => toggle(photo.id)}
                  className={`relative overflow-hidden rounded-lg border-2 ${checked ? 'border-primary' : 'border-transparent'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/photos/${photo.filename}`} alt="Foto produk" className="aspect-[4/5] w-full object-cover" />
                  {checked && <span className="absolute right-1 top-1 rounded bg-primary px-1.5 text-xs font-semibold text-primary-foreground">✓</span>}
                </button>
              )
            })}
          </div>
        )}
        <DialogFooter>
          <Button onClick={handleAdd} disabled={saving || selected.length === 0}>
            {saving ? 'Menambahkan...' : `Tambahkan ${selected.length} Foto`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
```

- [ ] **Step 14: Ganti `app/collections/[id]/page.tsx`**

```tsx
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { asc, desc, eq } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { CollectionSettings } from '@/components/collection-settings'
import { GalleryPicker } from '@/components/gallery-picker'
import { PhotoGrid } from '@/components/photo-grid'
import { db } from '@/db'
import { collectionPhotos, collections, photos } from '@/db/schema'

export const dynamic = 'force-dynamic'

export default async function CollectionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const collection = await db.select().from(collections).where(eq(collections.id, id)).get()
  if (!collection) notFound()

  const albumRows = await db
    .select({
      photoId: collectionPhotos.photoId,
      position: collectionPhotos.position,
      filename: photos.filename,
      affiliateLink: photos.affiliateLink,
    })
    .from(collectionPhotos)
    .innerJoin(photos, eq(collectionPhotos.photoId, photos.id))
    .where(eq(collectionPhotos.collectionId, id))
    .orderBy(asc(collectionPhotos.position))

  const galleryPhotos = await db.select().from(photos).orderBy(desc(photos.uploadedAt))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/collections">← Koleksi</Link>
          </Button>
          <h2 className="text-2xl font-semibold tracking-tight">{collection.name}</h2>
          <Badge variant={collection.status === 'active' ? 'default' : 'secondary'}>
            {collection.status === 'active' ? 'Aktif' : 'Paused'}
          </Badge>
        </div>
        <GalleryPicker
          collectionId={collection.id}
          allPhotos={galleryPhotos}
          alreadyInAlbum={albumRows.map((r) => r.photoId)}
        />
      </div>

      <PhotoGrid key={albumRows.map((p) => p.photoId).join(',')} collectionId={collection.id} initialPhotos={albumRows} />

      <Separator />

      <div className="max-w-xl">
        <h3 className="mb-3 text-lg font-medium">Pengaturan</h3>
        <CollectionSettings collection={{ ...collection, notes: collection.notes }} />
      </div>
    </div>
  )
}
```

- [ ] **Step 15: Hapus `components/photo-uploader.tsx`**

```bash
rm components/photo-uploader.tsx
```

- [ ] **Step 16: Update `app/collections/page.tsx`**

Grid album: thumbnail kini dari join. Ganti bagian data + render:

```tsx
import Link from 'next/link'
import { asc, desc, eq, sql } from 'drizzle-orm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NewCollectionDialog } from '@/components/new-collection-dialog'
import { db } from '@/db'
import { collectionPhotos, collections, photos, postings } from '@/db/schema'
import { formatCount } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function CollectionsPage() {
  const all = await db.select().from(collections).orderBy(desc(collections.createdAt))
  const joinRows = await db.select().from(collectionPhotos).orderBy(asc(collectionPhotos.position))
  const allPhotos = await db.select().from(photos)
  const countRows = await db
    .select({ collectionId: postings.collectionId, count: sql<number>`count(*)` })
    .from(postings)
    .groupBy(postings.collectionId)
  const countByCollection = new Map(countRows.map((r) => [r.collectionId, Number(r.count)]))
  const photoById = new Map(allPhotos.map((p) => [p.id, p]))
```

dan di dalam `all.map(...)`:

```tsx
          {all.map((c) => {
            const album = joinRows.filter((j) => j.collectionId === c.id)
            const thumbnail = album.length > 0 ? photoById.get(album[0].photoId) : undefined
            const postingsCount = countByCollection.get(c.id) ?? 0
            return (
              <Link key={c.id} href={`/collections/${c.id}`}>
                <Card className="h-full transition-colors hover:bg-muted/50">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base">{c.name}</CardTitle>
                      <Badge variant={c.status === 'active' ? 'default' : 'secondary'}>
                        {c.status === 'active' ? 'Aktif' : 'Paused'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/photos/${thumbnail.filename}`} alt={c.name} className="mb-3 aspect-[4/5] w-full rounded-md object-cover" />
                    ) : (
                      <div className="mb-3 flex aspect-[4/5] w-full items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">
                        Belum ada foto
                      </div>
                    )}
                    <p className="text-sm text-muted-foreground">
                      {formatCount(album.length)} foto · {formatCount(postingsCount)} komentar tersebar
                    </p>
                  </CardContent>
                </Card>
              </Link>
            )
          })}
```

(Buang import/variabel lama `photos` order-by-position jika tidak terpakai; `eq` mungkin tidak terpakai lagi — bersihkan sesuai lint.)

#### F. Verifikasi & commit

- [ ] **Step 17: Verifikasi penuh**

Run: `pnpm exec tsc --noEmit && pnpm lint && pnpm test`
Expected: tsc clean, lint 0 errors, semua test lulus (59 diharapkan: 57 lama yang sudah di-update + 2 schema baru dari Task 1).

Manual via `pnpm dev` (background):
1. Upload 3 foto ke `/gallery` dengan 3 link berbeda → grid 4:5 tampil.
2. Buat album "Test Album" (tanpa field link) di `/collections`.
3. Buka detail album → "Tambah dari Gallery" → pilih 2 foto → tambah; grid album 4:5 urutan benar.
4. Tambah lagi 1 foto yang sama → skipped (tidak duplikat).
5. Drag reorder → refresh → urutan tetap.
6. "Keluarkan" 1 foto → hilang dari album tapi masih ada di gallery.
7. Buat 1 akun test (`POST /api/accounts`), lalu pause album → report hunt via agent API → `GET /api/agent/tasks` (dengan key) → `{"tasks":[]}`; aktifkan album → task muncul dengan payload baru berisi `photos: [{url, affiliateLink}]` dan `affiliateLink` = link foto pertama.
8. Hapus album → foto tetap di gallery.
9. Bersihkan semua data test (DELETE album, akun test, hunt/task terkait via SQL, hapus foto gallery dari UI), pastikan `photos/` kosong dan semua tabel 0 baris. Stop dev server.

- [ ] **Step 18: Commit**

```bash
git add -A
git commit -m "feat: switch collections to album model over gallery photos"
```

### Task 4: Mock Agent, Hermes Brief, README + Final Verification

**Files:**
- Modify: `scripts/agent-mock.ts`, `docs/hermes-agent-brief.md`, `README.md`

**Interfaces:**
- Consumes: payload baru dari `GET /api/agent/tasks` (Task 3)

- [ ] **Step 1: Update `scripts/agent-mock.ts`**

Di bagian deklarasi type hasil `GET /api/agent/tasks`, ganti bentuknya:

```ts
  const data = (await call('GET', '/api/agent/tasks?limit=5')) as {
    tasks: Array<{ taskId: string; postUrl: string; accountUsername: string; photos: Array<{ url: string; affiliateLink: string }>; affiliateLink: string }>
  }
```

Di log caption posting sukses, pakai link dari payload:

```ts
    const succeed = Math.random() > 0.2
    if (succeed) {
      await call('POST', '/api/agent/postings', {
        taskId: task.taskId,
        commentPermalink: `${BASE_URL}/mock-comment/${task.taskId}`,
        captionUsed: `Lucu banget! Cek di sini: ${task.affiliateLink}`,
        postedAt: new Date().toISOString(),
      })
    } else {
```

- [ ] **Step 2: Update `docs/hermes-agent-brief.md`**

Ganti poin-poin yang menyebut `photoUrls`:

Di bagian "Siklus kerja", ganti:
```
   - `photoUrls` (urutan carousel), `captionTemplate`, `affiliateLink`
```
menjadi:
```
   - `photos` (daftar `{url, affiliateLink}` — urutan carousel; setiap foto punya link affiliate-nya sendiri), `captionTemplate`, `affiliateLink` (link foto pertama, untuk caption)
```

Dan ganti:
```
      - Upload semua foto dari `photoUrls` sebagai carousel pada balasan, sesuai urutan.
      - Tulis caption: buat variasi UNIK dari `captionTemplate` (jangan copy-paste persis antar komentar), ganti `{link}` dengan `affiliateLink`.
```
menjadi:
```
      - Upload semua foto dari `photos[].url` sebagai carousel pada balasan, sesuai urutan. Setiap foto merepresentasikan produk dengan `affiliateLink`-nya masing-masing.
      - Tulis caption: buat variasi UNIK dari `captionTemplate` (jangan copy-paste persis antar komentar), ganti `{link}` dengan `affiliateLink` (link foto pertama).
```

- [ ] **Step 3: Update `README.md`**

Ganti bullet fitur pertama:

```
- **Koleksi** — upload & susun foto produk, caption template, link affiliate.
```
menjadi:

```
- **Gallery** — upload foto produk bebas, masing-masing dengan link affiliate (Shopee).
- **Koleksi** — album yang mengambil foto dari gallery + caption template.
```

- [ ] **Step 4: Final check**

Run: `pnpm test` (semua lulus) dan `pnpm exec tsc --noEmit && pnpm lint` (bersih).

Smoke test E2E lengkap dengan `pnpm dev` (background) + `pnpm agent:mock`:
1. Buat 1 akun agent (`POST /api/accounts`), 2 foto gallery dengan link, 1 album berisi kedua foto.
2. `pnpm agent:mock` dua siklus → siklus pertama melaporkan hunt, siklus kedua mengeksekusi task.
3. Verifikasi: ada baris `postings` (atau task failed disengaja) dan log mock menampilkan `[GET] /api/agent/tasks... -> 200`.
4. Cleanup total: hapus album, akun, dan semua baris mock (hunts/metrics/tasks/postings/activity_log) via SQL; pastikan semua tabel 0 baris; stop dev server.

- [ ] **Step 5: Commit**

```bash
git add scripts/agent-mock.ts docs/hermes-agent-brief.md README.md
git commit -m "docs: update mock agent, hermes brief, and README for gallery model"
```

---

## Self-Review Notes (untuk pelaksana)

1. **Spec coverage**: gallery upload+link (§2,§3,§5) → Task 2; album join & picker (§2,§3,§5) → Task 1+3; payload agent per-foto (§3) → Task 3; mock/brief/README (§6) → Task 4; migrasi recreate (§2) → Task 1+3; test (§7) → Task 1+3.
2. **Konsistensi nama**: `collectionPhotos` (schema) / `collection_photos` (tabel), `photoId` (bukan `id`) di album context — dipakai konsisten di API, komponen, dan test.
3. **Urutan antar-task wajib**: Task 1 (schema transisi) → Task 2 (gallery, masih kompatibel dengan kode lama) → Task 3 (switch semua + drop legacy) → Task 4 (docs/mock). Setiap task berakhir hijau.
4. **Yang dihapus**: `components/photo-uploader.tsx` (Task 3 Step 15); kolom `collections.affiliateLink`, `photos.collectionId`, `photos.position` (migrasi Task 3).
5. **Peringatan**: Task 3 mengubah banyak file dalam satu commit — jalankan semua verifikasi (tsc/lint/test + manual 9 langkah) SEBELUM commit; jangan commit setengah jalan.

