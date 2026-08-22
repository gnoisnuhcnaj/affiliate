import { NextResponse } from 'next/server'
import { desc, eq, gte, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { accounts, postings } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { startOfTodayIso } from '@/lib/day-window'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const all = await db.select().from(accounts).orderBy(desc(accounts.createdAt))
    const todayRows = await db
      .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
      .from(postings)
      .where(gte(postings.postedAt, startOfTodayIso(new Date())))
      .groupBy(postings.accountId)
    const totalRows = await db
      .select({ accountId: postings.accountId, count: sql<number>`count(*)` })
      .from(postings)
      .groupBy(postings.accountId)
    const today = new Map(todayRows.map((r: { accountId: string; count: number }) => [r.accountId, Number(r.count)]))
    const total = new Map(totalRows.map((r: { accountId: string; count: number }) => [r.accountId, Number(r.count)]))

    const result = all.map((a: typeof accounts.$inferSelect) => ({
      id: a.id,
      username: a.username,
      dailyLimit: a.dailyLimit,
      status: a.status,
      usedToday: today.get(a.id) ?? 0,
      totalPostings: total.get(a.id) ?? 0,
    }))
    return NextResponse.json({ accounts: result })
  } catch (error) {
    console.error('GET accounts failed:', error)
    return NextResponse.json({ error: 'Failed to fetch accounts' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    // Auth check for write operation
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as { username?: string; dailyLimit?: number } | null
    const username = body?.username?.trim()
    if (!username) return NextResponse.json({ error: 'Username wajib diisi' }, { status: 400 })
    const dailyLimit = body?.dailyLimit && body.dailyLimit > 0 ? Math.round(Math.min(Math.max(1, body.dailyLimit), 250)) : 50

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')

    const existing = (await db.select().from(accounts).where(eq(accounts.username, username)))[0]
    if (existing) return NextResponse.json({ error: 'Username sudah terdaftar' }, { status: 409 })

    const id = nanoid()
    await db.insert(accounts).values({ id, username, dailyLimit })
    return NextResponse.json({ id })
  } catch (error) {
    console.error('POST accounts failed:', error)
    return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
  }
}
