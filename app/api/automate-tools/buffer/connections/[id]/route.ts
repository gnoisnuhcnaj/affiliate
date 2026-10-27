import { NextResponse } from 'next/server'
import { and, eq, sql } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts, bufferConnections } from '@/db/schema'
import { requirePagePermission } from '@/lib/api-auth-middleware'

/** Archive preserves credentials and historical publication bindings. */
export async function PATCH(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePagePermission('/accounts', 'manage')
  if (!auth.ok) return auth.response
  const { id } = await params
  const db = await getDbOrThrow()
  const archived = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74291)`)
    const rows = await tx.update(bufferConnections).set({ archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).where(eq(bufferConnections.id, id)).returning()
    if (!rows.length) return false
    await tx.update(accounts).set({ postnifyStatus: 'unknown', postnifyCheckedAt: null }).where(and(eq(accounts.automateTool, 'buffer'), eq(accounts.bufferConnectionId, id)))
    return true
  })
  return NextResponse.json({ ok: archived }, { status: archived ? 200 : 404 })
}
