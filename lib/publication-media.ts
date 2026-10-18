import { asc, eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { contents, contentSlides } from '@/db/schema'
import { safePhotoFilename } from './photos'

export async function contentMediaKeys(db: DbConnection, contentId: string): Promise<string[]> {
  const [content] = await db.select({ kind: contents.jenis, filename: contents.filename, video: contents.videoFilename }).from(contents).where(eq(contents.id, contentId)).limit(1)
  if (!content) throw new Error('Content tidak ditemukan')
  const keys = content.kind === 'reel' ? [content.video ?? ''] : [content.filename]
  if (content.kind === 'carousel') {
    const slides = await db.select({ filename: contentSlides.filename }).from(contentSlides).where(eq(contentSlides.contentId, contentId)).orderBy(asc(contentSlides.position))
    keys.push(...slides.map((slide) => slide.filename))
  }
  if (keys.some((key) => !safePhotoFilename(key))) throw new Error('Referensi media Content tidak lengkap atau tidak aman')
  return keys
}
