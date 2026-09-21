import { NextResponse } from 'next/server'
import { and, desc, eq, ilike, isNull, ne } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accountHistory, accounts, teamMembers } from '@/db/schema'
import { logActivity } from './activity-log'
import { pruneOrphanQueueRows } from './api-auto-schedule'
import { decryptSecret, encryptSecret } from './crypto'
import { memberNameMap, picDisplayName } from './pic'

/**
 * The unified account registry (ADR-0009). All credential handling lives
 * here: passwords are stored/kept encrypted, every real field change writes
 * one Riwayat Akun row, and password reveals are attributed through the
 * activity log. No DELETE — archiving replaces it.
 */

/** Logical history fields; 'password' rows always store ENCRYPTED values. */
const TEXT_FIELDS = ['platform', 'username', 'email', 'persona', 'pic', 'handledBy', 'status'] as const

export interface AccountView {
  id: string
  platform: string
  username: string
  email: string | null
  persona: string | null
  /** Resolved PIC display name — live member name via picMemberId, legacy `pic` fallback. */
  pic: string | null
  picMemberId: string | null
  /** Password presence only — the value itself never leaves the lib. */
  hasPassword: boolean
  dailyLimit: number | null
  handledBy: string | null
  status: string
  archivedAt: string | null
  createdAt: string
  /**
   * Connection to the publishing engine — 'unknown' | 'connected' | 'broken'.
   *
   * Named for the ENGINE, not for Postnify: ADR-0022 defines three engine
   * classes and Postnify is only the first, so spreading its name into the view
   * would bake one vendor into the Akun read path.
   */
  engineStatus: string
  /** The engine's own id for this Akun. Null when never linked. */
  engineIntegrationId: string | null
  /** When the status was last verified. Null = never checked. */
  engineCheckedAt: string | null
}

export interface AccountInput {
  platform?: string
  username?: string
  email?: string | null
  persona?: string | null
  /** Legacy free-text PIC — superseded by picMemberId, kept for history reads. */
  pic?: string | null
  picMemberId?: string | null
  /** undefined = unchanged; null = clear; non-empty = set (encrypted). */
  password?: string | null
  dailyLimit?: number | null
  handledBy?: string | null
  status?: string
}

function trimmed(value: string | null | undefined): string | null {
  const t = value?.trim()
  return t ? t : null
}

/** The shared 503 every set/reveal endpoint returns without the credentials key. */
export function credentialsUnavailableResponse(): NextResponse {
  return NextResponse.json({ error: 'CREDENTIALS_SECRET belum dikonfigurasi di server' }, { status: 503 })
}

/**
 * Indonesian error message, or null when the input is valid. requireIdentity
 * (create) demands the full identity — platform, username, email, password;
 * without it (PATCH) everything is optional/partial.
 */
export function validateAccount(body: AccountInput, requireIdentity = true): string | null {
  if (requireIdentity) {
    if (!trimmed(body.platform)) return 'Platform wajib diisi'
    if (!trimmed(body.username)) return 'Username wajib diisi'
    if (!trimmed(body.email)) return 'Email wajib diisi'
    if (!body.password?.trim()) return 'Password wajib diisi'
  }
  if (body.status !== undefined && !['active', 'paused'].includes(body.status)) {
    return 'Status harus active atau paused'
  }
  if (body.handledBy != null && !['agent', 'human'].includes(body.handledBy)) {
    return 'Tipe harus agent atau human'
  }
  if (body.dailyLimit != null && (!Number.isInteger(body.dailyLimit) || body.dailyLimit < 0)) {
    return 'dailyLimit harus angka bulat >= 0'
  }
  return null
}

function toView(row: typeof accounts.$inferSelect, memberNames?: Map<string, string>): AccountView {
  return {
    id: row.id,
    platform: row.platform,
    username: row.username,
    email: row.email,
    persona: row.persona,
    pic: memberNames ? picDisplayName(row.picMemberId, row.pic, memberNames) : row.pic,
    picMemberId: row.picMemberId,
    hasPassword: Boolean(row.passwordEncrypted),
    dailyLimit: row.dailyLimit,
    handledBy: row.handledBy,
    status: row.status,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    engineStatus: row.postnifyStatus,
    engineIntegrationId: row.postnifyIntegrationId,
    engineCheckedAt: row.postnifyCheckedAt,
  }
}

/** All accounts, newest first. Archived ones included — UI filters them. */
export async function listAccounts(db: DbConnection): Promise<AccountView[]> {
  const [all, memberNames] = await Promise.all([db.select().from(accounts).orderBy(desc(accounts.createdAt)), memberNameMap(db)])
  return all.map((row) => toView(row, memberNames))
}

/**
 * Normalise a platform name to the canonical lowercase form.
 *
 * Platform names are matched by exact string in several places that cannot all
 * be made case-insensitive — `SOURCE_PLATFORM = 'tiktok'` in the queue builder,
 * `API_SERVABLE_PLATFORMS` in the dispatch rules, `sameIdentity` when pairing a
 * source account with its targets. An account stored as "Tiktok" therefore
 * EXISTS in the registry but is invisible to every one of those: it never
 * appears in a TikTok picker, never becomes a queue source, never gets copied
 * to. That is exactly what happened to a real account before this existed.
 *
 * Lowercasing at the write boundary is the fix that holds, because it is the
 * one place every account passes through. The column stays free text — the
 * registry deliberately allows platforms this app does not know yet — so this
 * normalises the SPELLING, not the vocabulary.
 */
function normalizePlatform(value: string): string {
  return value.trim().toLowerCase()
}

/** True when an ACTIVE (non-archived) account other than excludeId owns platform+username. */
async function activeDuplicate(
  db: DbConnection,
  platform: string,
  username: string,
  excludeId?: string,
): Promise<boolean> {
  const row = (
    await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          ilike(accounts.platform, platform),
          ilike(accounts.username, username),
          isNull(accounts.archivedAt),
          excludeId ? ne(accounts.id, excludeId) : undefined,
        ),
      )
      .limit(1)
  )[0]
  return Boolean(row)
}

/**
 * Create a registry account. Returns the new id, or 'duplicate' when an
 * active account with the same platform + username exists.
 */
export async function createAccount(db: DbConnection, body: AccountInput): Promise<string | 'duplicate' | 'bad_pic'> {
  const platform = normalizePlatform(body.platform!)
  const username = body.username!.trim()
  if (await activeDuplicate(db, platform, username)) return 'duplicate'

  // PIC = team member. Resolve the FK up front; the name is snapshotted into
  // `pic` as the legacy fallback (same convention as contents/products).
  let picMemberId: string | null = null
  let picName: string | null = null
  if (body.picMemberId) {
    const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, body.picMemberId)).limit(1))[0]
    if (!member) return 'bad_pic'
    picMemberId = member.id
    picName = member.name
  }

  const id = nanoid()
  await db.insert(accounts).values({
    id,
    platform,
    username,
    email: trimmed(body.email),
    persona: trimmed(body.persona),
    pic: picName,
    picMemberId,
    passwordEncrypted: body.password ? encryptSecret(body.password) : null,
    dailyLimit: body.dailyLimit ?? null,
    handledBy: trimmed(body.handledBy) ?? 'human',
    status: body.status ?? 'active',
  })
  return id
}

async function writeHistory(
  db: DbConnection,
  accountId: string,
  field: string,
  oldValue: string | null,
  newValue: string | null,
): Promise<void> {
  await db.insert(accountHistory).values({ id: nanoid(), accountId, field, oldValue, newValue })
}

async function getRow(db: DbConnection, id: string): Promise<typeof accounts.$inferSelect | undefined> {
  return (await db.select().from(accounts).where(eq(accounts.id, id)).limit(1))[0]
}

/**
 * Update editable fields. Server-side diff against the current row: exactly
 * one history row per REAL change (identical values write nothing).
 * Returns 'ok' | 'not_found' | 'duplicate'.
 */
export async function updateAccount(
  db: DbConnection,
  id: string,
  body: AccountInput,
): Promise<'ok' | 'not_found' | 'duplicate' | 'bad_pic'> {
  const row = await getRow(db, id)
  if (!row) return 'not_found'

  const nextUsername = body.username !== undefined ? body.username.trim() : row.username
  // Normalised on the way in, so editing an account cannot reintroduce the
  // spelling the create path just stopped accepting — including the case where
  // someone fixes "Tiktok" by re-typing it as "Tiktok" again.
  const nextPlatform = body.platform !== undefined ? normalizePlatform(body.platform) : row.platform
  if (
    nextUsername.toLowerCase() !== row.username.toLowerCase() ||
    nextPlatform.toLowerCase() !== row.platform.toLowerCase()
  ) {
    if (await activeDuplicate(db, nextPlatform, nextUsername, id)) return 'duplicate'
  }

  // PIC change: body.picMemberId = '' clears; undefined = unchanged. The
  // snapshot text + history follow the same pattern as other TEXT_FIELDS.
  if (body.picMemberId !== undefined) {
    const memberId = body.picMemberId?.trim() || null
    if (memberId) {
      const member = (await db.select().from(teamMembers).where(eq(teamMembers.id, memberId)).limit(1))[0]
      if (!member) return 'bad_pic'
      if (row.picMemberId !== member.id) {
        await db.update(accounts).set({ picMemberId: member.id, pic: member.name }).where(eq(accounts.id, id))
        await writeHistory(db, id, 'pic', row.pic, member.name)
      }
    } else if (row.picMemberId !== null) {
      await db.update(accounts).set({ picMemberId: null, pic: null }).where(eq(accounts.id, id))
      await writeHistory(db, id, 'pic', row.pic, null)
    }
  }

  for (const field of TEXT_FIELDS) {
    const incoming = body[field]
    if (incoming === undefined) continue
    const newValue = trimmed(incoming)
    if ((row[field] ?? null) === newValue) continue
    await db
      .update(accounts)
      .set({ [field]: newValue })
      .where(eq(accounts.id, id))
    await writeHistory(db, id, field, row[field] ?? null, newValue)
  }

  if (body.password !== undefined) {
    // Compare PLAINTEXTS: AES-GCM uses a random IV per encryption, so
    // re-encrypting the unchanged password would yield a different ciphertext
    // and fake a history row. An unreadable stored value counts as changed.
    let currentPlain: string | null = null
    if (row.passwordEncrypted) {
      try {
        currentPlain = decryptSecret(row.passwordEncrypted)
      } catch {
        currentPlain = null
      }
    }
    const nextPlain: string | null = body.password || null
    if (currentPlain !== nextPlain) {
      const newEncrypted = nextPlain ? encryptSecret(nextPlain) : null
      await db.update(accounts).set({ passwordEncrypted: newEncrypted }).where(eq(accounts.id, id))
      // History keeps BOTH ends encrypted so old passwords stay recoverable.
      await writeHistory(db, id, 'password', row.passwordEncrypted, newEncrypted)
    }
  }

  if (body.dailyLimit !== undefined && row.dailyLimit !== body.dailyLimit) {
    await db.update(accounts).set({ dailyLimit: body.dailyLimit }).where(eq(accounts.id, id))
    await writeHistory(db, id, 'dailyLimit', row.dailyLimit === null ? null : String(row.dailyLimit), body.dailyLimit === null ? null : String(body.dailyLimit))
  }

  return 'ok'
}

/** Archive (soft delete) — records the archivedAt change in the history. */
export async function archiveAccount(db: DbConnection, id: string): Promise<'ok' | 'not_found'> {
  const row = await getRow(db, id)
  if (!row) return 'not_found'
  if (row.archivedAt) return 'ok'
  const archivedAt = new Date().toISOString()
  await db.update(accounts).set({ archivedAt }).where(eq(accounts.id, id))
  await writeHistory(db, id, 'archivedAt', null, archivedAt)
  // Retiring an Akun retires the work that could only go out through it. The
  // queue rows are cleared HERE, at the moment the orphan is created, rather
  // than left for a later refresh: until then the panel would show a row
  // naming an account the registry no longer offers, with no way to post it.
  await pruneOrphanQueueRows(db)
  return 'ok'
}

/** Un-archive; refused when another active account owns the same login. */
export async function restoreAccount(db: DbConnection, id: string): Promise<'ok' | 'conflict' | 'not_found'> {
  const row = await getRow(db, id)
  if (!row) return 'not_found'
  if (!row.archivedAt) return 'ok'
  if (await activeDuplicate(db, row.platform, row.username, id)) return 'conflict'
  await db.update(accounts).set({ archivedAt: null }).where(eq(accounts.id, id))
  await writeHistory(db, id, 'archivedAt', row.archivedAt, null)
  return 'ok'
}

/**
 * Decrypt and reveal the live password — ALWAYS attributed: revealedBy goes
 * to the activity log so access has a name attached (ADR-0009).
 * Returns null when the account has no stored password.
 */
export async function revealAccountPassword(db: DbConnection, id: string, revealedBy: string): Promise<string | null> {
  const row = await getRow(db, id)
  if (!row?.passwordEncrypted) return null
  const password = decryptSecret(row.passwordEncrypted)
  await logActivity(db, 'account_password_revealed', { accountId: id, username: row.username, platform: row.platform, revealedBy })
  return password
}

/** Decrypt one historical password pair (same audit trail as live reveals). */
export async function revealHistoryValue(
  db: DbConnection,
  historyId: string,
  revealedBy: string,
): Promise<{ oldValue: string | null; newValue: string | null } | null> {
  const row = (await db.select().from(accountHistory).where(eq(accountHistory.id, historyId)).limit(1))[0]
  if (!row || row.field !== 'password') return null
  const result = {
    oldValue: row.oldValue ? decryptSecret(row.oldValue) : null,
    newValue: row.newValue ? decryptSecret(row.newValue) : null,
  }
  await logActivity(db, 'account_history_password_revealed', { accountId: row.accountId, historyId, revealedBy })
  return result
}
