'use client'

import { SidebarInset, useSidebar } from '@/components/ui/sidebar'

/**
 * On mobile the page title (top-left) renders as a unified button pill matching
 * Creator Space and opens the left navigation drawer (with no extra icon).
 * On desktop it renders as plain heading text.
 */
export function MobileNavigationTitle({ children }: { children: React.ReactNode }) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return <>{children}</>

  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={openMobile}
      onClick={() => setOpenMobile(true)}
      className="inline-flex h-9 cursor-pointer items-center rounded-full border border-black/[0.08] bg-white px-3.5 align-middle text-[16px] leading-none font-bold tracking-[-0.025em] whitespace-nowrap text-zinc-950 shadow-[0_6px_18px_-4px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.03)] transition-[transform,background-color] duration-150 outline-none select-none hover:bg-zinc-50 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring dark:border-white/[0.09] dark:bg-white/[0.05] dark:text-zinc-50 dark:shadow-none dark:hover:bg-white/[0.09]"
    >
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
      style={{
        transform: progress > 0 ? `translateX(calc(min(18rem, 80vw) * ${progress}))` : undefined,
        transitionDuration: mobileDragProgress === null || mobileDragProgress === undefined ? undefined : '0ms',
      }}
      className="relative z-10 origin-right transition-[transform,border-radius] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] data-[mobile-navigation-open=true]:rounded-l-3xl has-[.cs-liquid-surface]:md:!m-0 has-[.cs-liquid-surface]:md:!rounded-none has-[.cs-liquid-surface]:md:!shadow-none motion-reduce:transition-none"
    >
      {children}
    </SidebarInset>
  )
}
