import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { stagedMediaUploads } from '@/db/schema'

export async function requireOwnedStagedMedia(db: DbConnection, key: string, ownerId: string, uploadId?: string) {
  const [row] = await db.select().from(stagedMediaUploads).where(and(eq(stagedMediaUploads.key, key), eq(stagedMediaUploads.ownerId, ownerId)))
  if (!row || (uploadId !== undefined && row.uploadId !== uploadId) || row.operationId || row.status === 'consumed') throw new Error('Upload bukan milik Anda atau sudah digunakan')
  return row
}
