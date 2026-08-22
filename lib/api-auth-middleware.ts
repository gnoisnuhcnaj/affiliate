import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { verifySessionToken, warnAuthDisabled, SESSION_COOKIE } from './dashboard-auth'

/**
 * Server-side gate for dashboard API routes. Complements middleware:
 * - When DASHBOARD_PASSWORD is set, requires a valid session cookie.
 * - When unset (local dev), everything passes with a loud warning.
 *
 * Returns a 401 NextResponse to reject the request, or null to continue.
 */
export async function requireAuth(): Promise<NextResponse | null> {
  warnAuthDisabled()
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return null
}
