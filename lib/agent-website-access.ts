import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'

const SETTING_KEY = 'agent_website_access_v1'
/** Newest last. Entries of agents that were disconnected long ago fall off the front. */
const MAX_ENTRIES = 500
const storedSchema = z.array(z.string().min(1).max(100)).catch([])

async function readIds(db: DbConnection): Promise<string[]> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, SETTING_KEY))
  if (!row) return []
  try {
    return storedSchema.parse(JSON.parse(row.value))
  } catch {
    return []
  }
}

/**
 * Which connected agents may also use the website data (ADR-0105). Kept beside the phone
 * permission instead of inside it: agents approved before this existed were only given the phone.
 */
export async function listWebsiteAccess(db: DbConnection): Promise<ReadonlySet<string>> {
  return new Set(await readIds(db))
}

export async function setWebsiteAccess(db: DbConnection, delegationId: string, allowed: boolean): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${SETTING_KEY}))`)
    const others = (await readIds(tx)).filter((id) => id !== delegationId)
    const value = JSON.stringify((allowed ? [...others, delegationId] : others).slice(-MAX_ENTRIES))
    const updatedAt = new Date().toISOString()
    await tx
      .insert(appSettings)
      .values({ key: SETTING_KEY, value, updatedAt })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt } })
  })
}
