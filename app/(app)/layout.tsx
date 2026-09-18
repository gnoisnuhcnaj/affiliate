import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/app-sidebar'
import { SiteHeader } from '@/components/site-header'

/**
 * Dashboard chrome for every authenticated page.
 *
 * This lives in a route group rather than the root layout so that /login —
 * which sits outside this group — renders as a full, standalone page. Putting
 * the shell in app/layout.tsx meant the login screen appeared inside the
 * sidebar it was supposed to unlock, showing an empty navigation and a
 * "mode terbuka (dev)" footer for a visitor who had not logged in yet.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider
      // Starts as the icon rail. The Workspace (ADR-0028) needs the width for
      // three panels, and a rail is still navigation — the tooltip names each
      // item, and the trigger in the header opens the full sidebar. Toggling it
      // open is remembered by the provider's own cookie.
      defaultOpen={false}
      style={
        {
          // dashboard-01 ships 72 (288px); our flat nav is tighter at 56 (224px)
          '--sidebar-width': 'calc(var(--spacing) * 56)',
          '--header-height': 'calc(var(--spacing) * 12)',
        } as React.CSSProperties
      }
    >
      <AppSidebar variant="inset" />
      <SidebarInset>
        <SiteHeader />
        <div className="flex flex-1 flex-col">
          <div className="@container/main flex flex-1 flex-col">
            <div className="flex flex-col gap-4 px-4 py-4 md:gap-6 md:py-6 lg:px-6">{children}</div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
