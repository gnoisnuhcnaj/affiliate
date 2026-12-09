'use client'

import { SidebarInset, useSidebar } from '@/components/ui/sidebar'

/**
 * On mobile the page title (top-left) is the navigation trigger, with no
 * extra icon; the panel reveals from the left. On desktop it is plain text.
 */
export function MobileNavigationTitle({ children }: { children: React.ReactNode }) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return <>{children}</>

  return (
    <button type="button" aria-haspopup="dialog" aria-expanded={openMobile} onClick={() => setOpenMobile(true)} className="cursor-pointer rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
      <span className="sr-only"> · Buka navigasi</span>
    </button>
  )
}

export function MobileNavigationInset({ children }: { children: React.ReactNode }) {
  const { isMobile, openMobile, mobileDragProgress } = useSidebar()
  const progress = isMobile && openMobile ? 1 - (mobileDragProgress ?? 0) : 0
  return (
    <SidebarInset
      data-mobile-navigation-open={isMobile && openMobile}
      style={{ transform: `translateX(calc(min(18rem, 80vw) * ${progress}))`, transitionDuration: mobileDragProgress === null || mobileDragProgress === undefined ? undefined : '0ms' }}
      className="relative z-10 origin-right transition-[transform,border-radius] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] data-[mobile-navigation-open=true]:rounded-l-3xl motion-reduce:transition-none"
    >
      {children}
    </SidebarInset>
  )
}
