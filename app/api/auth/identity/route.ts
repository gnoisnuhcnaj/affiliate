import { NextResponse } from 'next/server'
import { resolveSessionMember } from '@/lib/api-auth-middleware'

export const dynamic = 'force-dynamic'

/**
 * The logged-in staff member (with current role), resolved from the session
 * cookie — login itself now establishes identity (ADR-0010). Returns 401 when
 * auth is enabled and the session member is archived/unknown, so the sidebar
 * redirects to /login. Dev fail-open (no secret env) returns the synthetic
 * DEV_MEMBER — local development needs no login and sees admin UI.
 */
export async function GET() {
  try {
    const { member, response } = await resolveSessionMember()
    if (response) return response
    return NextResponse.json({ member })
  } catch (error) {
    console.error('GET identity failed:', error)
    return NextResponse.json({ error: 'Failed to fetch identity' }, { status: 500 })
  }
}
