import { NextResponse } from 'next/server'
import { getDb } from '@/db'
import { verifyAgentAuth } from '@/lib/api-auth'
import { fetchAndAssignTasks } from '@/lib/api-tasks'
import { handleApiError } from '@/lib/api-error-handler'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    if (!verifyAgentAuth(request)) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    }
    const url = new URL(request.url)
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 5) || 5, 1), 20)
    const db = await getDb()
    const tasks = await fetchAndAssignTasks(db, limit)
    return NextResponse.json({ tasks })
  } catch (error) {
    console.error('GET /api/agent/tasks error:', error)
    return NextResponse.json({ error: 'Failed to fetch tasks' }, { status: 500 })
  }
}
