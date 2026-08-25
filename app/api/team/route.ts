import { NextResponse } from 'next/server'
import { getDbOrThrow } from '@/db'
import type { TeamMemberType } from '@/db/schema'
import { requireAuth } from '@/lib/api-auth-middleware'
import { createTeamMember, listTeamMembers, validateTeamMember } from '@/lib/api-team'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const db = await getDbOrThrow()
    const members = await listTeamMembers(db)
    return NextResponse.json({ members })
  } catch (error) {
    console.error('GET team failed:', error)
    return NextResponse.json({ error: 'Failed to fetch team members' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const denied = await requireAuth()
    if (denied) return denied

    const body = (await request.json().catch(() => null)) as { name?: string; type?: string; notes?: string } | null
    const validationError = validateTeamMember(body ?? {})
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

    const db = await getDbOrThrow()
    const id = await createTeamMember(db, {
      name: body!.name!,
      type: body!.type!.trim() as TeamMemberType,
      notes: body?.notes,
    })
    return NextResponse.json({ id }, { status: 201 })
  } catch (error) {
    console.error('POST team failed:', error)
    return NextResponse.json({ error: 'Failed to create team member' }, { status: 500 })
  }
}
