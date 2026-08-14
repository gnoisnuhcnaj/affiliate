import { NextResponse } from 'next/server'
import { getDb } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { fetchAndAssignTasks } from '@/lib/api-tasks'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!verifyAgentAuth(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const url = new URL(request.url)
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 5) || 5, 1), 20)
  const baseUrl = process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000'
  const db = await getDb()
  const tasks = await fetchAndAssignTasks(db, limit, baseUrl)
  return NextResponse.json({ tasks })
}
