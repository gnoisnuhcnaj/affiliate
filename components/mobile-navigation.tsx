'use client'

import { useEffect } from 'react'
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
  const activeOpen = isMobile && openMobile
  const progress = activeOpen ? 1 - (mobileDragProgress ?? 0) : 0
  const isDragging = mobileDragProgress !== null && mobileDragProgress !== undefined
  const curveRadiusPx = Math.round(progress * 34)
  const verticalInsetPx = Math.round(progress * 8)

  // Match iOS Safari status-bar tint to the deep panel background while open,
  // and restore the page theme color when closed.
  useEffect(() => {
    if (!activeOpen || typeof document === 'undefined') return
    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    const previous = Array.from(metas).map((meta) => meta.content)
    const isDark = document.documentElement.classList.contains('dark')
    const openColor = isDark ? '#0a0a0c' : '#eef1f6'
    metas.forEach((meta) => {
      meta.content = openColor
    })
    return () => {
      metas.forEach((meta, idx) => {
        if (previous[idx]) meta.content = previous[idx]
      })
    }
  }, [activeOpen])

  return (
    <SidebarInset
      data-mobile-navigation-open={activeOpen}
      style={{
        transform:
          progress > 0
            ? `translateX(calc(min(19.5rem, 80vw) * ${progress}))`
            : undefined,
        borderTopLeftRadius: progress > 0 ? `${curveRadiusPx}px` : undefined,
        borderBottomLeftRadius: progress > 0 ? `${curveRadiusPx}px` : undefined,
        marginTop: progress > 0 ? `${verticalInsetPx}px` : undefined,
        marginBottom: progress > 0 ? `${verticalInsetPx}px` : undefined,
        height: progress > 0 ? `calc(100dvh - ${verticalInsetPx * 2}px)` : undefined,
        transitionDuration: isDragging ? '0ms' : undefined,
      }}
      className="relative z-10 origin-right transition-[transform,border-radius,margin,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] data-[mobile-navigation-open=true]:overflow-hidden data-[mobile-navigation-open=true]:rounded-l-[34px] data-[mobile-navigation-open=true]:border-y data-[mobile-navigation-open=true]:border-l data-[mobile-navigation-open=true]:border-slate-900/[0.12] data-[mobile-navigation-open=true]:shadow-[-14px_0_34px_rgba(15,23,42,0.12)] has-[.cs-liquid-surface]:md:!m-0 has-[.cs-liquid-surface]:md:!rounded-none has-[.cs-liquid-surface]:md:!shadow-none motion-reduce:transition-none dark:data-[mobile-navigation-open=true]:border-white/[0.14] dark:data-[mobile-navigation-open=true]:shadow-[-18px_0_44px_rgba(0,0,0,0.68)]"
    >
      {children}
      {progress > 0 && (
        <div
          aria-hidden="true"
          style={{
            opacity: progress,
            transitionDuration: isDragging ? '0ms' : undefined,
          }}
          className="pointer-events-none absolute inset-0 z-40 bg-slate-950/[0.12] transition-opacity duration-300 dark:bg-black/40"
        />
      )}
    </SidebarInset>
  )
}
