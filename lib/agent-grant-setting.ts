import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'

/** Newest last. Entries of agents that were disconnected long ago fall off the front. */
const MAX_ENTRIES = 500
const storedSchema = z.array(z.string().min(1).max(100)).catch([])

/** Something the owner allowed for some connected agents, kept beside their phone permission. */
export function grantSetting(key: string) {
  async function read(db: DbConnection): Promise<string[]> {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key))
    if (!row) return []
    try {
      return storedSchema.parse(JSON.parse(row.value))
    } catch {
      return []
    }
  }
  return {
    async list(db: DbConnection): Promise<ReadonlySet<string>> {
      return new Set(await read(db))
    },
    async set(db: DbConnection, delegationId: string, allowed: boolean): Promise<void> {
      await db.transaction(async (transaction) => {
        const tx = transaction as DbConnection
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)
        const others = (await read(tx)).filter((id) => id !== delegationId)
        const value = JSON.stringify((allowed ? [...others, delegationId] : others).slice(-MAX_ENTRIES))
        const updatedAt = new Date().toISOString()
        await tx
          .insert(appSettings)
          .values({ key, value, updatedAt })
          .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt } })
      })
    },
  }
}
