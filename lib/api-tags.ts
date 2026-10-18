import 'server-only'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { contentTags, tagRegistry } from '@/db/schema'
import { TAG_COLORS, type RegisteredTag, type TagColor } from './tag-registry'
import { TAG_MAX_COUNT, TAG_MAX_LENGTH } from './tags'

function nameValue(value: string) {
  const name = value.replace(/\s+/g, ' ').trim()
  if (!name || name.length > TAG_MAX_LENGTH) throw new Error('Nama Tag wajib diisi, maksimal 64 karakter')
  return name
}
function colorValue(value: string): TagColor {
  if (!TAG_COLORS.includes(value as TagColor)) throw new Error('Warna Tag tidak dikenali')
  return value as TagColor
}
function view(row: typeof tagRegistry.$inferSelect): RegisteredTag { return { id: row.id, name: row.name, color: colorValue(row.color), revision: row.revision, archivedAt: row.archivedAt } }
export async function listTags(db: DbConnection): Promise<RegisteredTag[]> { return (await db.select().from(tagRegistry).orderBy(asc(tagRegistry.nameKey))).map(view) }
export async function createTag(db: DbConnection, input: { name: string; color: string }): Promise<RegisteredTag> {
  const name = nameValue(input.name)
  const [row] = await db.insert(tagRegistry).values({ id: nanoid(), name, nameKey: name.toLowerCase(), color: colorValue(input.color) }).returning()
  return view(row)
}
export async function updateTag(db: DbConnection, id: string, input: { name?: string; color?: string; archived?: boolean; expectedRevision: number }): Promise<RegisteredTag> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74292)`)
    const name = input.name === undefined ? undefined : nameValue(input.name)
    const rows = await tx.update(tagRegistry).set({ ...(name ? { name, nameKey: name.toLowerCase() } : {}), ...(input.color !== undefined ? { color: colorValue(input.color) } : {}), ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date().toISOString() : null } : {}), revision: input.expectedRevision + 1, updatedAt: new Date().toISOString() }).where(and(eq(tagRegistry.id, id), eq(tagRegistry.revision, input.expectedRevision))).returning()
    if (!rows.length) throw new Error('Tag sudah berubah atau tidak ditemukan')
    return view(rows[0])
  })
}
export function parseTagIds(input: unknown): string[] {
  let raw: unknown = input
  if (typeof input === 'string') { try { raw = JSON.parse(input) } catch { throw new Error('Tag harus berupa daftar ID terdaftar') } }
  if (!Array.isArray(raw) || raw.length > TAG_MAX_COUNT || raw.some((id) => typeof id !== 'string' || !id.trim())) throw new Error('Pilih maksimal 12 Tag terdaftar')
  return [...new Set(raw as string[])]
}
export async function validateContentTags(db: DbConnection, ids: string[], contentId?: string): Promise<void> {
  if (!ids.length) return
  const rows = await db.select().from(tagRegistry).where(inArray(tagRegistry.id, ids))
  const old = contentId ? await db.select().from(contentTags).where(eq(contentTags.contentId, contentId)) : []
  if (rows.length !== ids.length) throw new Error('Tag belum terdaftar')
  if (rows.some((row) => row.archivedAt && !old.some((relation) => relation.tagId === row.id))) throw new Error('Tag sudah diarsipkan')
}
export async function assignContentTags(db: DbConnection, contentId: string, ids: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74292)`)
    const clean = parseTagIds(ids)
    await validateContentTags(tx as DbConnection, clean, contentId)
    await tx.delete(contentTags).where(eq(contentTags.contentId, contentId))
    if (clean.length) await tx.insert(contentTags).values(clean.map((tagId, position) => ({ contentId, tagId, position })))
  })
}
export async function listContentTagDetails(db: DbConnection): Promise<Map<string, RegisteredTag[]>> {
  const rows = await db.select({ contentId: contentTags.contentId, tag: tagRegistry }).from(contentTags).innerJoin(tagRegistry, eq(tagRegistry.id, contentTags.tagId)).orderBy(asc(contentTags.position))
  const map = new Map<string, RegisteredTag[]>()
  for (const row of rows) { const tags = map.get(row.contentId) ?? []; tags.push(view(row.tag)); map.set(row.contentId, tags) }
  return map
}
