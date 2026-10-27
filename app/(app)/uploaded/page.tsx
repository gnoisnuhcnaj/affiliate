import { UnggahanPanel } from '@/components/unggahan-panel'
import { requirePageAccess } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export default async function UploadedPage({ searchParams }: { searchParams: Promise<{ cart?: string | string[] }> }) {
  await requirePageAccess('/uploaded')
  const initialCartIncomplete = (await searchParams).cart === 'incomplete'
  return (
    // No gap and no cap here. The PANEL owns both: it carries the one `gap-4`
    // that separates the control row from the table (matching /content's
    // `mt-4`), and the one viewport cap on the table. A gap or a cap in both
    // places would add up silently — 24px here plus 16px there read as 40px of
    // dead space, and two competing caps mean the tighter one wins with nothing
    // on screen saying why. That is how 15 rows came to show 11.
    //
    // Leaving the page unconstrained means a long page may scroll, which is
    // the normal behaviour of every other dashboard page here: the sidebar
    // wrapper is `min-h-svh` (`sidebar.tsx:145`), a floor rather than a cap.
    // Changing that would bound all nine pages at once, and a page whose
    // content legitimately runs long would then need its own scroller — shared
    // chrome, not this page's call.
    <div>
      {/* The heading and the subheading both moved INTO the panel's control
          row, matching /content: one control strip per page. The subtitle went
          with it rather than staying behind — it was costing a full row of
          vertical space for a sentence the sidebar already implies. */}
      <UnggahanPanel key={initialCartIncomplete ? 'cart-incomplete' : 'all'} initialCartIncomplete={initialCartIncomplete} />
    </div>
  )
}
