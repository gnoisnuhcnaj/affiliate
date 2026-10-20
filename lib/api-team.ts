import { and, desc, eq, ne } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { STAFF_ROLES, TEAM_MEMBER_TYPES, teamMembers, type StaffRole, type TeamMemberType } from '@/db/schema'
import { normalizeUsername, verifyPasswordHash } from './staff-auth'
import { normalizeAllowedPages } from './pages'
import { principalMappings, revokePrincipalSessions } from './auth/enrollment-guard'

export interface TeamMemberView {
  id: string
  name: string
  type: string
  status: string
  notes: string | null
  createdAt: string
  username: string | null
  role: StaffRole
  /** Governed pages this member may open (lib/pages.ts). Null = all pages. */
  allowedPages: string[] | null
  /** May edit a product's affiliate links — off by default, admin-granted. */
  canManageAffiliateLinks: boolean
}

/**
 * Explicit column projection — NEVER select the whole row: `passwordHash`
 * must not leak into API responses (GET /api/team is consumed by the browser).
 */
export const memberColumns = {
  id: teamMembers.id,
  name: teamMembers.name,
  type: teamMembers.type,
  status: teamMembers.status,
  notes: teamMembers.notes,
  createdAt: teamMembers.createdAt,
  username: teamMembers.username,
  role: teamMembers.role,
  allowedPages: teamMembers.allowedPages,
  canManageAffiliateLinks: teamMembers.canManageAffiliateLinks,
}

type MemberRow = {
  id: string
  name: string
  type: string
  status: string
  notes: string | null
  createdAt: string
  username: string | null
  role: string
  allowedPages: string[] | null
  canManageAffiliateLinks: boolean
}

function toView(row: MemberRow): TeamMemberView {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    status: row.status,
    notes: row.notes ?? null,
    createdAt: row.createdAt,
    username: row.username ?? null,
    role: (STAFF_ROLES as readonly string[]).includes(row.role) ? (row.role as StaffRole) : 'viewer',
    allowedPages: Array.isArray(row.allowedPages) ? row.allowedPages : null,
    canManageAffiliateLinks: Boolean(row.canManageAffiliateLinks),
  }
}

/** Shared row→view mapper for other libs (identity.ts etc.) using `memberColumns`. */
export function memberToView(row: MemberRow): TeamMemberView {
  return toView(row)
}

/** All team members, newest first. */
export async function listTeamMembers(db: DbConnection): Promise<TeamMemberView[]> {
  const rows = await db.select(memberColumns).from(teamMembers).orderBy(desc(teamMembers.createdAt))
  return rows.map(toView)
}

/** Active humans only — the candidate pool for Content PIC. Agents never qualify. */
export async function listHumanMembers(db: DbConnection): Promise<TeamMemberView[]> {
  const rows = await db
    .select(memberColumns)
    .from(teamMembers)
    .where(and(eq(teamMembers.type, 'human'), eq(teamMembers.status, 'active')))
    .orderBy(desc(teamMembers.createdAt))
  return rows.map(toView)
}

/**
 * The active member behind a session id, with its current role — the lookup
 * behind requireRole() (fresh per request so demotion/archiving applies
 * instantly to writes). Null when the id is unknown or the member is inactive.
 */
export async function getActiveStaffMember(
  db: DbConnection,
  memberId: string,
): Promise<(TeamMemberView & { role: StaffRole }) | null> {
  if (!memberId) return null
  const row = (
    await db
      .select(memberColumns)
      .from(teamMembers)
      .where(and(eq(teamMembers.id, memberId), eq(teamMembers.status, 'active')))
      .limit(1)
  )[0]
  return row ? toView(row) : null
}

/** Indonesian error message, or null when the input is valid. */
export function validateTeamMember(body: { name?: string; type?: string }): string | null {
  if (!body.name?.trim()) return 'Nama wajib diisi'
  if (!(TEAM_MEMBER_TYPES as readonly string[]).includes(body.type?.trim() ?? '')) {
    return 'Tipe harus human atau agent'
  }
  return null
}

/**
 * Validate the login-credential fields an admin may attach to a member.
 * `username`/`password` absent = not touched; empty string = invalid (clearing
 * credentials is expressed differently by each route). Returns an Indonesian
 * error message, or null when everything present is valid.
 */
export function validateStaffCredentials(body: {
  username?: string
  password?: string
  role?: string
  type?: string
}): string | null {
  const wantsLogin = body.username !== undefined || body.password !== undefined
  if (body.type === 'agent' && wantsLogin) {
    return 'Agent tidak boleh punya login'
  }
  if (body.username !== undefined) {
    if (!/^[a-z0-9._-]{3,20}$/.test(body.username)) {
      return 'Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip'
    }
  }
  if (body.password !== undefined && body.password.length < 8) {
    return 'Password minimal 8 karakter'
  }
  if (body.role !== undefined && !(STAFF_ROLES as readonly string[]).includes(body.role)) {
    return 'Peran harus admin, editor, atau viewer'
  }
  return null
}

/**
 * Friendly pre-check for the unique username — the DB constraint is the
 * backstop. `excludeId` lets an edit keep its own username.
 */
export async function usernameTaken(
  db: DbConnection,
  username: string,
  excludeId?: string,
): Promise<boolean> {
  const where = excludeId
    ? and(eq(teamMembers.username, username), ne(teamMembers.id, excludeId))
    : eq(teamMembers.username, username)
  const rows = await db.select({ id: teamMembers.id }).from(teamMembers).where(where).limit(1)
  return rows.length > 0
}

/**
 * Create a team member. Duplicate names are allowed on purpose — real people
 * share names; attribution is by id.
 */
export async function createTeamMember(
  db: DbConnection,
  body: {
    id?: string
    name: string
    type: TeamMemberType
    notes?: string
    username?: string
    passwordHash?: string
    role?: StaffRole
    allowedPages?: string[] | null
  },
): Promise<string> {
  const id = body.id ?? nanoid()
  await db.insert(teamMembers).values({
    id,
    name: body.name.trim(),
    type: body.type,
    notes: body.notes?.trim() || null,
    username: body.username ?? null,
    passwordHash: body.passwordHash ?? null,
    role: body.role ?? 'viewer',
    allowedPages: normalizeAllowedPages(body.allowedPages),
  })
  return id
}

export interface TeamMemberUpdates {
  name?: string
  type?: TeamMemberType
  status?: 'active' | 'inactive'
  notes?: string | null
  /** Admin-only credential fields (normalized username; pre-hashed password). */
  username?: string | null
  passwordHash?: string | null
  role?: StaffRole
  /** null = unrestricted (all pages); [] collapses to null via normalizeAllowedPages. */
  allowedPages?: string[] | null
  canManageAffiliateLinks?: boolean
}

/** Deactivating (status inactive) keeps the row — past attribution stays resolvable. */
export async function updateTeamMember(db: DbConnection, id: string, updates: TeamMemberUpdates): Promise<void> {
  const mappings = await principalMappings(db, 'staff', id)
  let provider = process.env.AUTH_PROVIDER?.trim() || 'legacy'
  try { provider = (await import('./auth/runtime-config')).readAuthRuntimeConfig(process.env).provider } catch { provider = 'supabase' }
  if (provider === 'supabase' && !mappings.length && (updates.username !== undefined || updates.passwordHash !== undefined)) {
    throw new Error('Kredensial lokal dinonaktifkan saat Supabase Auth aktif')
  }
  if (mappings.length && (updates.username !== undefined || updates.passwordHash !== undefined || updates.type === 'agent')) {
    const [current] = await db.select({ username: teamMembers.username }).from(teamMembers).where(eq(teamMembers.id, id)).limit(1)
    if (updates.passwordHash !== undefined || updates.type === 'agent' || updates.username !== current?.username) {
      throw new Error('Login sudah dikelola Auth pusat; gunakan endpoint pengelolaan password, bukan kredensial lokal')
    }
  }
  if (updates.status === 'inactive' || updates.role !== undefined || updates.allowedPages !== undefined || updates.canManageAffiliateLinks !== undefined) {
    await revokePrincipalSessions(db, 'staff', id)
  }
  const set: Record<string, unknown> = {}
  if (updates.name !== undefined) set.name = updates.name.trim()
  if (updates.type !== undefined) set.type = updates.type
  if (updates.status !== undefined) set.status = updates.status
  if (updates.notes !== undefined) set.notes = updates.notes?.trim() || null
  if (updates.username !== undefined) set.username = updates.username
  if (updates.passwordHash !== undefined) set.passwordHash = updates.passwordHash
  if (updates.role !== undefined) set.role = updates.role
  if (updates.allowedPages !== undefined) set.allowedPages = normalizeAllowedPages(updates.allowedPages)
  if (updates.canManageAffiliateLinks !== undefined) set.canManageAffiliateLinks = updates.canManageAffiliateLinks
  if (Object.keys(set).length === 0) return
  await db.update(teamMembers).set(set).where(eq(teamMembers.id, id))
}

/**
 * Authenticate a staff login (ADR-0010): look up by username (human only),
 * require an active row with a password hash, and verify the plaintext.
 * The username is normalized here (defense in depth — callers normalize too).
 * Null on ANY failure — the caller returns one generic error so the response
 * never reveals whether the username exists.
 */
export async function authenticateStaff(
  db: DbConnection,
  rawUsername: string,
  password: string,
): Promise<TeamMemberView | null> {
  const username = normalizeUsername(rawUsername)
  const row = (
    await db
      .select(memberColumns)
      .from(teamMembers)
      .where(and(eq(teamMembers.username, username), eq(teamMembers.type, 'human')))
      .limit(1)
  )[0]
  const view = row ? toView(row) : null
  if (!view || view.status !== 'active') return null

  const stored = (
    await db
      .select({ passwordHash: teamMembers.passwordHash })
      .from(teamMembers)
      .where(eq(teamMembers.id, view.id))
      .limit(1)
  )[0]?.passwordHash
  if (!stored || !verifyPasswordHash(password, stored)) return null
  return view
}

/**
 * Archive (soft delete) — "hapus" a member keeps the row and just sets status
 * to inactive. FK references (contents/products/accounts/unggahans
 * pic_member_id) keep resolving the member's name, so past attribution stays
 * readable until a next PIC re-edits the row. Idempotent. Also the login
 * kill-switch: inactive members cannot authenticate.
 */
export async function archiveTeamMember(db: DbConnection, id: string): Promise<{ ok: boolean }> {
  await revokePrincipalSessions(db, 'staff', id)
  await db.update(teamMembers).set({ status: 'inactive' }).where(eq(teamMembers.id, id))
  return { ok: true }
}
