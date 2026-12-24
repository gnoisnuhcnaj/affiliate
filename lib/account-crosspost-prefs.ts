import 'server-only'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'
import { normalizeUsername } from './auto-schedule'

export const ACCOUNT_CROSSPOST_PREFS_KEY = 'account_crosspost_prefs_v1'
export const MAX_CROSSPOST_IDENTITIES = 500
const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isSafeCrossPostIdentity(identity: string): boolean {
  return identity.length > 0 && identity.length <= 120 && !FORBIDDEN_OBJECT_KEYS.has(identity)
}

export const accountCrossPostSettingSchema = z.strictObject({
  instagramToFacebook: z.boolean().default(false),
  instagramToThreads: z.boolean().default(false),
})

export type AccountCrossPostSetting = z.infer<typeof accountCrossPostSettingSchema>

const accountCrossPostMapSchema = z.record(z.string().min(1).max(120), accountCrossPostSettingSchema)

export type AccountCrossPostPrefsMap = Record<string, AccountCrossPostSetting>

export const EMPTY_CROSSPOST_SETTING: AccountCrossPostSetting = {
  instagramToFacebook: false,
  instagramToThreads: false,
}

function sanitizeCrossPostMap(raw: AccountCrossPostPrefsMap): AccountCrossPostPrefsMap {
  const out: AccountCrossPostPrefsMap = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!isSafeCrossPostIdentity(key)) continue
    out[key] = value
  }
  return out
}

export async function getAccountCrossPostPrefsMap(
  db: DbConnection,
): Promise<AccountCrossPostPrefsMap> {
  const rows = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, ACCOUNT_CROSSPOST_PREFS_KEY))
    .limit(1)
  const raw = rows[0]?.value
  if (!raw) return {}
  try {
    const parsed = accountCrossPostMapSchema.safeParse(JSON.parse(raw))
    return parsed.success ? sanitizeCrossPostMap(parsed.data) : {}
  } catch {
    return {}
  }
}

export async function getIdentityCrossPostPrefs(
  db: DbConnection,
  identityOrUsername: string | null | undefined,
): Promise<AccountCrossPostSetting> {
  const normalized = normalizeUsername(identityOrUsername ?? '')
  if (!isSafeCrossPostIdentity(normalized)) return { ...EMPTY_CROSSPOST_SETTING }
  const map = await getAccountCrossPostPrefsMap(db)
  return Object.hasOwn(map, normalized) ? { ...map[normalized] } : { ...EMPTY_CROSSPOST_SETTING }
}

export const updateAccountCrossPostInputSchema = z.strictObject({
  identity: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine(
      (value) => isSafeCrossPostIdentity(normalizeUsername(value)),
      'Identitas akun tidak valid',
    ),
  instagramToFacebook: z.boolean().optional(),
  instagramToThreads: z.boolean().optional(),
})

export async function setIdentityCrossPostPrefs(
  db: DbConnection,
  rawInput: z.infer<typeof updateAccountCrossPostInputSchema>,
): Promise<{
  identity: string
  setting: AccountCrossPostSetting
  prefs: AccountCrossPostPrefsMap
}> {
  const input = updateAccountCrossPostInputSchema.parse(rawInput)
  const identity = normalizeUsername(input.identity)
  if (!isSafeCrossPostIdentity(identity)) {
    throw new Error('Identitas akun tidak valid')
  }

  return db.transaction(async (transaction) => {
    const tx = transaction as DbConnection
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`app-settings:${ACCOUNT_CROSSPOST_PREFS_KEY}`}))`,
    )

    const current = await getAccountCrossPostPrefsMap(tx)
    const hadKey = Object.hasOwn(current, identity)
    const prev = hadKey ? current[identity] : EMPTY_CROSSPOST_SETTING
    const nextSetting: AccountCrossPostSetting = {
      instagramToFacebook: input.instagramToFacebook ?? prev.instagramToFacebook,
      instagramToThreads: input.instagramToThreads ?? prev.instagramToThreads,
    }

    const nextMap: AccountCrossPostPrefsMap = { ...current }
    if (!nextSetting.instagramToFacebook && !nextSetting.instagramToThreads) {
      delete nextMap[identity]
    } else {
      if (!hadKey && Object.keys(nextMap).length >= MAX_CROSSPOST_IDENTITIES) {
        throw new Error(`Batas maksimum ${MAX_CROSSPOST_IDENTITIES} identitas cross-post tercapai`)
      }
      nextMap[identity] = nextSetting
    }

    const nowIso = new Date().toISOString()
    const serialized = JSON.stringify(nextMap)
    await tx
      .insert(appSettings)
      .values({
        key: ACCOUNT_CROSSPOST_PREFS_KEY,
        value: serialized,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          value: serialized,
          updatedAt: nowIso,
        },
      })

    return {
      identity,
      setting: nextSetting,
      prefs: nextMap,
    }
  })
}

/** Hand one identity's preference to another, keeping anything already enabled there. */
export async function moveIdentityCrossPostPrefs(
  db: DbConnection,
  previous: string,
  next: string,
): Promise<void> {
  const from = await getIdentityCrossPostPrefs(db, previous)
  if (!from.instagramToFacebook && !from.instagramToThreads) return
  const to = await getIdentityCrossPostPrefs(db, next)
  await setIdentityCrossPostPrefs(db, { identity: previous, ...EMPTY_CROSSPOST_SETTING })
  await setIdentityCrossPostPrefs(db, {
    identity: next,
    instagramToFacebook: from.instagramToFacebook || to.instagramToFacebook,
    instagramToThreads: from.instagramToThreads || to.instagramToThreads,
  })
}
