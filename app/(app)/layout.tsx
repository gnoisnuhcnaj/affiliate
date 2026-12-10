import { SidebarProvider } from '@/components/ui/sidebar'
import { MobileNavigationInset } from '@/components/mobile-navigation'
import { StaffDiscussionNotifications } from '@/components/discussion-notifications'
import { MobileUploadFailureNotifications } from '@/components/mobile-upload-failure-notifications'
import { AppSidebar } from '@/components/app-sidebar'
import { MotionProvider } from '@/components/motion-provider'
import { requireDashboardSession } from '@/lib/page-access'
import { cookies } from 'next/headers'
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
  const cookieStore = await cookies()
  const defaultSidebarOpen = cookieStore.get('sidebar_state')?.value !== 'false'
  return (
    <MotionProvider>
      <StaffDiscussionNotifications />
      <MobileUploadFailureNotifications />
      <SidebarProvider
        defaultOpen={defaultSidebarOpen}
        className="overflow-x-clip"
        style={
          {
            '--sidebar-width': '16rem',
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
              <div className="flex flex-col gap-4 px-4 py-4 has-[.cs-liquid-surface]:p-0 md:gap-6 md:py-6 lg:px-6">{children}</div>
            </div>
          </div>
        </MobileNavigationInset>
      </SidebarProvider>
    </MotionProvider>
  )
}
