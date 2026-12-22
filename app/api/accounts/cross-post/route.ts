import { NextResponse } from 'next/server'
import { isNull } from 'drizzle-orm'
import { getDbOrThrow } from '@/db'
import { accounts } from '@/db/schema'
import {
  EMPTY_CROSSPOST_SETTING,
  getAccountCrossPostPrefsMap,
  setIdentityCrossPostPrefs,
  updateAccountCrossPostInputSchema,
} from '@/lib/account-crosspost-prefs'
import { recordAccountHistoryEvent } from '@/lib/api-accounts'
import { requirePagePermission, resolveSessionMember } from '@/lib/api-auth-middleware'
import { accountIdentityKey, normalizeUsername } from '@/lib/auto-schedule'
import { readAuthJson, sameOriginMutation } from '@/lib/auth/request-security'
import { hasPagePermission } from '@/lib/pages'

const CROSS_POST_HISTORY_PLATFORMS = new Set(['instagram', 'facebook', 'threads'])

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } as const

export async function GET() {
  const { member, response } = await resolveSessionMember()
  if (response) return response
  if (
    !member ||
    (!hasPagePermission(member, '/accounts', 'view') &&
      !hasPagePermission(member, '/content', 'view'))
  ) {
    return NextResponse.json({ error: 'Akses ditolak' }, { status: 403, headers: HEADERS })
  }
  try {
    const db = await getDbOrThrow()
    const prefs = await getAccountCrossPostPrefsMap(db)
    return NextResponse.json({ prefs }, { headers: HEADERS })
  } catch {
    return NextResponse.json(
      { error: 'Gagal memuat pengaturan cross-post akun' },
      { status: 500, headers: HEADERS },
    )
  }
}

export async function POST(request: Request) {
  if (!sameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin ditolak' }, { status: 403, headers: HEADERS })
  }
  const gate = await requirePagePermission('/accounts', 'edit')
  if (!gate.ok) return gate.response
  try {
    const raw = await readAuthJson(request, 4096)
    const parsed = updateAccountCrossPostInputSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Permintaan pengaturan cross-post tidak valid' },
        { status: 400, headers: HEADERS },
      )
    }
    const db = await getDbOrThrow()
    const normalizedIdentity = normalizeUsername(parsed.data.identity)
    const prevPrefsMap = await getAccountCrossPostPrefsMap(db)
    const prevSetting = Object.hasOwn(prevPrefsMap, normalizedIdentity)
      ? prevPrefsMap[normalizedIdentity]
      : EMPTY_CROSSPOST_SETTING

    const result = await setIdentityCrossPostPrefs(db, parsed.data)

    const fbChanged = prevSetting.instagramToFacebook !== result.setting.instagramToFacebook
    const threadsChanged = prevSetting.instagramToThreads !== result.setting.instagramToThreads
    if (fbChanged || threadsChanged) {
      try {
        const activeAccounts = await db
          .select({
            id: accounts.id,
            platform: accounts.platform,
            username: accounts.username,
            groupName: accounts.groupName,
          })
          .from(accounts)
          .where(isNull(accounts.archivedAt))

        const matchingAccounts = activeAccounts.filter(
          (row) =>
            accountIdentityKey(row) === result.identity &&
            CROSS_POST_HISTORY_PLATFORMS.has(row.platform.trim().toLowerCase()),
        )

        for (const acc of matchingAccounts) {
          if (fbChanged) {
            await recordAccountHistoryEvent(db, {
              accountId: acc.id,
              field: 'crossPostFacebook',
              oldValue: prevSetting.instagramToFacebook ? 'on' : 'off',
              newValue: result.setting.instagramToFacebook ? 'on' : 'off',
              changedBy: gate.member.name,
            })
          }
          if (threadsChanged) {
            await recordAccountHistoryEvent(db, {
              accountId: acc.id,
              field: 'crossPostThreads',
              oldValue: prevSetting.instagramToThreads ? 'on' : 'off',
              newValue: result.setting.instagramToThreads ? 'on' : 'off',
              changedBy: gate.member.name,
            })
          }
        }
      } catch (historyError) {
        console.error('Failed to record cross-post history:', historyError)
      }
    }

    return NextResponse.json({ ok: true, ...result }, { headers: HEADERS })
  } catch {
    return NextResponse.json(
      { error: 'Gagal menyimpan pengaturan cross-post akun' },
      { status: 500, headers: HEADERS },
    )
  }
}
