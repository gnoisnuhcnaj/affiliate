import { AccountRegistryPanel } from '@/components/account-registry-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function AccountsPage() {
  await requirePageAccess('/accounts')
  // No heading row of its own: the panel owns the title, the "Tampilkan arsip"
  // toggle and the two actions, so they share ONE control row — the arrangement
  // /content, /brand-product and /team use. A heading here would put the title
  // in a different flex parent from the buttons, where `ml-auto` cannot reach
  // the page's right edge.
  return (
    <div className="flex flex-col gap-6">
      <AccountRegistryPanel />
    </div>
  )
}