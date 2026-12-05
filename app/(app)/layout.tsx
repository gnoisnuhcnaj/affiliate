import { SidebarProvider } from '@/components/ui/sidebar'
import { MobileNavigationInset } from '@/components/mobile-navigation'
import { StaffDiscussionNotifications } from '@/components/discussion-notifications'
import { MobileUploadFailureNotifications } from '@/components/mobile-upload-failure-notifications'
import { AppSidebar } from '@/components/app-sidebar'
import { MotionProvider } from '@/components/motion-provider'
import { requireDashboardSession } from '@/lib/page-access'
import { connection } from 'next/server'

/**
 * Dashboard chrome for every authenticated page.
 *
 * This lives in a route group rather than the root layout so that /login —
 * which sits outside this group — renders as a full, standalone page. Putting
 * the shell in app/layout.tsx meant the login screen appeared inside the
 * sidebar it was supposed to unlock, showing an empty navigation and a
 * "mode terbuka (dev)" footer for a visitor who had not logged in yet.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Authentication needs runtime secrets; never evaluate it during prerendering.
  await connection()
  await requireDashboardSession()
  return (
    <MotionProvider>
      <StaffDiscussionNotifications />
      <MobileUploadFailureNotifications />
      <SidebarProvider
        // Permanently the icon rail, and it CANNOT be opened.
        //
        // The full sidebar was tried for navigation clarity and rejected: the
        // Workspace needs the width, and the labels cost more than they earn. The
        // rail keeps every destination one click away, with the name on hover.
        //
        // `open` (controlled) rather than `defaultOpen`, because the point is
        // that nothing may widen it — a toggle would let one click take the
        // Workspace's width back, and the cookie would then remember that for a
        // week. The header trigger and Cmd/Ctrl+B are removed to match; leaving
        // either would be a control that silently does nothing.
        open={false}
        className="overflow-x-clip"
        style={
          {
            // dashboard-01 ships 72 (288px); our flat nav is tighter at 56 (224px)
            '--sidebar-width': 'calc(var(--spacing) * 56)',
          } as React.CSSProperties
        }
      >
        <AppSidebar variant="inset" />
        <MobileNavigationInset>
          {/* No site header. Everything it held moved or went: the theme toggle
              and Keluar are in the sidebar's footer, the page title was redundant
              (the rail's active item says where you are), and the sidebar trigger
              had nothing left to toggle. Removing the bar rather than emptying it
              is the whole point — an empty 48px strip costs the height it was
              supposed to give back. */}
          <div className="flex flex-1 flex-col">
            <div className="@container/main flex flex-1 flex-col">
              <div className="flex flex-col gap-4 px-4 py-4 md:gap-6 md:py-6 lg:px-6">{children}</div>
            </div>
          </div>
        </MobileNavigationInset>
      </SidebarProvider>
    </MotionProvider>
  )
}
