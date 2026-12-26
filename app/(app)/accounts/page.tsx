import { AccountRegistryPanel } from '@/components/account-registry-panel'
import { getDb, type DbConnection } from '@/db'
import {
  getAccountCrossPostPrefsMap,
  type AccountCrossPostPrefsMap,
} from '@/lib/account-crosspost-prefs'
import { listAccounts, type AccountView } from '@/lib/api-accounts'
import { requirePageAccessMember } from '@/lib/page-access'
import { hasPagePermission } from '@/lib/pages'

export const dynamic = 'force-dynamic'

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const member = await requirePageAccessMember('/accounts')
  const canSeePii = hasPagePermission(member, '/accounts', 'manage')

  let initialAccounts: AccountView[] | undefined
  let initialCrossPostPrefs: AccountCrossPostPrefsMap | undefined
  try {
    const db = await getDb()
    if (db) {
      const typedDb = db as DbConnection
      const [accountsResult, crossPostResult] = await Promise.all([
        listAccounts(typedDb, canSeePii),
        getAccountCrossPostPrefsMap(typedDb).catch((error) => {
          console.error('SSR cross-post prefs prefetch failed:', error)
          return undefined
        }),
      ])
      initialAccounts = accountsResult
      initialCrossPostPrefs = crossPostResult
    }
  } catch (error) {
    console.error('SSR accounts prefetch failed:', error)
  }

  // No heading row of its own: the panel owns the title, the "Tampilkan arsip"
  // toggle and the two actions, so they share ONE control row — the arrangement
  // /content, /brand-product and /team use. A heading here would put the title
  // in a different flex parent from the buttons, where `ml-auto` cannot reach
  // the page's right edge.
  return (
    <div className="flex flex-col gap-6">
      <AccountRegistryPanel
        initialAccounts={initialAccounts}
        initialCrossPostPrefs={initialCrossPostPrefs}
        initialTab={(await searchParams).tab === 'devices' ? 'devices' : undefined}
      />
    </div>
  )
}
