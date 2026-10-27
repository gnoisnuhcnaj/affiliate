import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import { requirePagePermission } from '@/lib/api-auth-middleware'
import { getCaptionTemplate, setCaptionTemplate } from '@/lib/settings'

export const dynamic = 'force-dynamic'

/** GET /api/settings/caption — the agent's comment caption template. */
export async function GET() {
  try {
    const gate = await requirePagePermission('/auto-comment', 'view')
    if (!gate.ok) return gate.response

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    return NextResponse.json({ captionTemplate: await getCaptionTemplate(db) })
  } catch (error) {
    console.error('GET caption template failed:', error)
    return NextResponse.json({ error: 'Failed to fetch caption template' }, { status: 500 })
  }
}

/** PATCH /api/settings/caption — update the template (admin only). */
export async function PATCH(request: Request) {
  try {
    const auth = await requirePagePermission('/auto-comment', 'manage')
    if (!auth.ok) return auth.response

    const body = (await request.json().catch(() => null)) as { captionTemplate?: unknown } | null
    const value = body?.captionTemplate
    if (typeof value !== 'string' || value.trim().length === 0) {
      return NextResponse.json({ error: 'Template caption wajib diisi' }, { status: 400 })
    }

    const db = await getDbOrThrow()
    if (!db) throw new Error('Database not available')
    await setCaptionTemplate(db, value)
    return NextResponse.json({ captionTemplate: value })
  } catch (error) {
    console.error('PATCH caption template failed:', error)
    return NextResponse.json({ error: 'Failed to update caption template' }, { status: 500 })
  }
}
