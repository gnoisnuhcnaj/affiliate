import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { getDbOrThrow } from '@/db'
import { STAFF_ROLES, teamMembers, type StaffRole } from '@/db/schema'
import { hashPassword, isValidPassword, normalizeUsername } from '@/lib/staff-auth'
import { usernameTaken } from '@/lib/api-team'

export const dynamic = 'force-dynamic'

/**
 * One-time bootstrap for the very first dashboard admin.
 *
 * The database is only reachable from inside the Docker network (host `db`),
 * so `pnpm staff:create` cannot be run from a laptop. This endpoint is the
 * way out of that chicken-and-egg problem: no admin exists yet, so no one can
 * log in to create one.
 *
 * Two independent locks keep it from being a permanent backdoor:
 *
 * 1. `BOOTSTRAP_ADMIN_TOKEN` must be set on the server AND supplied here. With
 *    the env unset the route is inert (404), which is the default state.
 * 2. It refuses to run once ANY member already has a login. The door closes
 *    by itself the moment the first admin exists.
 */

function forbidden(): NextResponse {
  // Deliberately 404 rather than 403: an unset token should not advertise
  // that this endpoint exists at all.
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}

export async function POST(request: Request) {
  // Fresh Supabase installs must not create a competing local-password admin.
  if (process.env.AUTH_PROVIDER?.trim() === 'supabase') return forbidden()
  try {
    const expected = process.env.BOOTSTRAP_ADMIN_TOKEN
    if (!expected) return forbidden()

    let body: { token?: string; name?: string; username?: string; password?: string; role?: string }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Body harus JSON' }, { status: 400 })
    }

    if (!body.token || body.token !== expected) {
      return NextResponse.json({ error: 'Token tidak valid' }, { status: 401 })
    }

    const { name, username, password, role } = body
    if (!name || !username || !password) {
      return NextResponse.json({ error: 'name, username, dan password wajib diisi' }, { status: 400 })
    }
    if (!isValidPassword(password)) {
      return NextResponse.json({ error: 'Password harus 6–256 karakter' }, { status: 400 })
    }

    const normalized = normalizeUsername(username)
    if (!/^[a-z0-9._-]{3,20}$/.test(normalized)) {
      return NextResponse.json(
        { error: 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip' },
        { status: 400 },
      )
    }
    if (role !== undefined && !(STAFF_ROLES as readonly string[]).includes(role)) {
      return NextResponse.json({ error: 'Peran harus admin, editor, atau viewer' }, { status: 400 })
    }

    const db = await getDbOrThrow()

    // Lock #2: refuse once any login exists — no second admin, ever.
    const existing = await db
      .select({ id: teamMembers.id })
      .from(teamMembers)
      .where(eq(teamMembers.type, 'human'))
      .limit(1)
    if (existing.length > 0) {
      return NextResponse.json(
        { error: 'Admin sudah ada — endpoint bootstrap sudah tidak berlaku lagi' },
        { status: 409 },
      )
    }

    if (await usernameTaken(db, normalized)) {
      return NextResponse.json({ error: 'Username sudah dipakai' }, { status: 409 })
    }

    const id = nanoid()
    await db.insert(teamMembers).values({
      id,
      name: name.trim(),
      type: 'human',
      notes: null,
      username: normalized,
      passwordHash: hashPassword(password),
      role: (role ?? 'admin') as StaffRole,
      allowedPages: null,
      status: 'active',
      createdAt: new Date().toISOString(),
    })

    return NextResponse.json({ ok: true, id, username: normalized, role: role ?? 'admin' })
  } catch (error) {
    console.error('POST setup/bootstrap-admin failed:', error)
    return NextResponse.json({ error: 'Bootstrap gagal' }, { status: 500 })
  }
}
