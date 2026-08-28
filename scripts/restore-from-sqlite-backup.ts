/**
 * Emergency recovery: rebuild the local PGlite database (data/pg) from the
 * SQLite backup (data/app.db). Use when data/pg is corrupted (PGlite aborts
 * on startup, e.g. after a hard kill of the dev server during a write).
 *
 * Steps:
 *   1. Stop any running dev server (only ONE process may open data/pg).
 *   2. Move the corrupted folder aside: mv data/pg data/pg.corrupt-$(date +%s)
 *   3. Run: pnpm tsx scripts/restore-from-sqlite-backup.ts
 *   4. Verify, then optionally delete the .corrupt folder.
 *
 * Requires better-sqlite3 (devDependency, kept for exactly this purpose).
 * NOTE: data/app.db is a point-in-time backup — rows created after the last
 * backup snapshot are NOT restored. Photos themselves live in R2, so only DB
 * rows are involved.
 */
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import * as schema from '../db/schema'

async function main() {
  const dataDir = path.join(process.cwd(), 'data')
  const pgDir = path.join(dataDir, 'pg')
  const backupPath = path.join(dataDir, 'app.db')

  if (!fs.existsSync(backupPath)) {
    console.error('Backup data/app.db tidak ditemukan — tidak bisa restore.')
    process.exit(1)
  }
  if (fs.existsSync(pgDir)) {
    console.error('data/pg masih ada — sisihkan dulu: mv data/pg data/pg.corrupt-$(date +%s)')
    console.error('(Jangan timpa; simpan sebagai cadangan sampai restore terbukti berhasil.)')
    process.exit(1)
  }

  const client = new PGlite(pgDir)
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') })
  console.log('PGlite baru dibuat + migrations applied')

  const src = new Database(backupPath, { readonly: true })
  const cols = (src.prepare('SELECT * FROM collections').all() as Array<Record<string, unknown>>).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      captionTemplate: r.caption_template as string,
      status: r.status as string,
      notes: r.notes as string | null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    }))
  const phs = (src.prepare('SELECT * FROM photos').all() as Array<Record<string, unknown>>).map((r) => ({
      id: r.id as string,
      filename: r.filename as string,
      affiliateLink: r.affiliate_link as string,
      productName: (r.product_name as string | null) ?? '',
      brand: (r.brand as string | null) ?? '',
      picName: (r.pic_name as string | null) ?? '',
      uploadedAt: r.uploaded_at as string,
    }))
  const joins = (src.prepare('SELECT * FROM collection_photos').all() as Array<Record<string, unknown>>).map((r) => ({
      collectionId: r.collection_id as string,
      contentId: r.photo_id as string,
      position: r.position as number,
    }))

  if (cols.length) await db.insert(schema.collections).values(cols)
  if (phs.length) await db.insert(schema.contents).values(phs)
  if (joins.length) await db.insert(schema.collectionContents).values(joins)

  console.log(`Restored: ${cols.length} collections, ${phs.length} photos, ${joins.length} joins`)
  await client.close()
  src.close()
  console.log('RESTORE OK — jalankan pnpm dev dan verifikasi.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
