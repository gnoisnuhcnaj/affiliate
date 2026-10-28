'use client'

import { useCurrentUser } from '@/hooks/use-current-user'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { SidebarInset, useSidebar } from '@/components/ui/sidebar'

/** Keep the desktop rail fixed; mobile reveals navigation from the right. */
export function MobileNavigationAvatar() {
  const { user } = useCurrentUser()
  const { openMobile, setOpenMobile } = useSidebar()
  const initials = (user?.name ?? '').trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('') || '?'

  return (
    <Button type="button" variant="ghost" size="icon" className="shrink-0 rounded-full md:hidden" aria-label="Buka navigasi" aria-expanded={openMobile} onClick={() => setOpenMobile(true)}>
      <Avatar className="size-9"><AvatarFallback>{initials}</AvatarFallback></Avatar>
    </Button>
  )
}

export function MobileNavigationInset({ children }: { children: React.ReactNode }) {
  const { isMobile, openMobile } = useSidebar()
  return (
    <SidebarInset
      data-mobile-navigation-open={isMobile && openMobile}
      className="origin-left transition-[transform,border-radius,filter] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] data-[mobile-navigation-open=true]:-translate-x-[min(18rem,80vw)] data-[mobile-navigation-open=true]:rounded-r-3xl data-[mobile-navigation-open=true]:brightness-75 motion-reduce:transform-none motion-reduce:transition-none"
    >
      {children}
    </SidebarInset>
  )
}
