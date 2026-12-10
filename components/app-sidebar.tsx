'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'

import { BookOpenText, ChevronDown, Clapperboard, ContactRound, Flame, Images, LayoutDashboard, Package, PanelLeftClose, PanelLeftOpen, Share2, UploadCloud, UsersRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/hooks/use-current-user'
import { NavUser } from './nav-user'
import {
  CreatorSpaceSidebarUnreadSection,
  useCreatorSpaceUnreadInbox,
} from './creator-space-sidebar-inbox'
import { hasPagePermission, PAGE_GROUPS } from '@/lib/pages'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'

export interface NavItem {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  disabledReason?: string
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

const PANEL_SYSTEM_FONT =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, "Inter", "Segoe UI", Roboto, sans-serif'

/** Icon per nav href — the only client-side addition to the page registry (lib/pages.ts). */
const NAV_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  '/': LayoutDashboard,
  '/content': Images,
  '/brand-product': Package,
  '/uploaded': UploadCloud,
  '/auto-comment': Share2,
  '/hunting': Flame,
  '/creator-space': Clapperboard,
  '/accounts': ContactRound,
  '/team': UsersRound,
  '/docs': BookOpenText,
}

const OverviewItem: NavItem = { href: '/', label: 'Overview', icon: LayoutDashboard }
const DocsItem: NavItem = { href: '/docs', label: 'Documentation', icon: BookOpenText }

/** Navigation labels and grouping follow the page registry; grants remain server-authoritative. */
export const NAV_GROUPS: NavGroup[] = PAGE_GROUPS.map((group, index) => ({
  label: group.label,
  items: [
    ...(index === 0 ? [OverviewItem] : []),
    ...group.pages.map((page): NavItem => ({
      href: page.key,
      label: page.label,
      icon: NAV_ICONS[page.key],
      ...(['/auto-comment', '/hunting'].includes(page.key) ? { disabledReason: 'Belum tersedia untuk dibuka' } : {}),
    })),
    ...(index === PAGE_GROUPS.length - 1 ? [DocsItem] : []),
  ],
}))

export function isActivePath(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname.startsWith(href)
}

function SidebarBrand() {
  const { open, toggleSidebar } = useSidebar()
  return (
    <div className="flex items-center justify-between gap-2 px-1.5 pt-1 pb-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
      <div className="flex min-w-0 items-baseline gap-2.5 group-data-[collapsible=icon]:hidden">
        <span
          style={{ fontFamily: PANEL_SYSTEM_FONT, letterSpacing: '-0.018em' }}
          className="text-[28px] leading-none font-bold text-zinc-950 md:text-[23px] dark:text-zinc-50"
        >
          Affiliate
        </span>
        <Image
          src="/livougroup-logo.png"
          alt="LIVOUgroup"
          width={701}
          height={111}
          className="h-auto w-[62px] shrink-0 translate-y-[0.5px] opacity-60 md:w-[56px] dark:invert"
        />
      </div>
      <button
        type="button"
        aria-label={open ? 'Perkecil sidebar' : 'Perbesar sidebar'}
        title={open ? 'Perkecil sidebar' : 'Perbesar sidebar'}
        onClick={toggleSidebar}
        className="hidden size-7.5 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:flex"
      >
        {open ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
      </button>
    </div>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname()
  const { user } = useCurrentUser()
  const { setOpenMobile } = useSidebar()
  const [unreadExpanded, setUnreadExpanded] = useState(true)

  const canViewCreatorSpace = !!user && hasPagePermission(user, '/creator-space', 'view')
  const { unreadRows, totalUnreadCount } = useCreatorSpaceUnreadInbox('staff', canViewCreatorSpace)

  // Hide inaccessible destinations even while identity is still loading.
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      !!user && hasPagePermission(user, item.href, 'view'),
    ),
  })).filter((group) => group.items.length > 0)

  return (
    <Sidebar
      collapsible="icon"
      mobileReveal
      mobileSide="left"
      style={{ fontFamily: PANEL_SYSTEM_FONT }}
      mobileClassName="max-w-[80vw] overscroll-contain px-2 pt-[max(0.85rem,env(safe-area-inset-top))] pb-[max(0.85rem,env(safe-area-inset-bottom))] motion-reduce:animate-none"
      {...props}
    >
      <SidebarHeader className="pb-2">
        <SidebarBrand />
      </SidebarHeader>

      <SidebarContent className="gap-5 px-2 group-data-[collapsible=icon]:gap-2 group-data-[collapsible=icon]:px-2">
        {visibleGroups.map((group) => (
          <SidebarGroup key={group.label} className="p-0">
            <SidebarGroupLabel className="h-auto px-1.5 pb-2 text-[10.5px] leading-none font-semibold tracking-[0.08em] text-slate-500 uppercase group-data-[collapsible=icon]:hidden dark:text-[#6e7280]">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <div className="overflow-hidden rounded-[20px] border border-slate-900/[0.085] bg-white group-data-[collapsible=icon]:overflow-visible group-data-[collapsible=icon]:rounded-none group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent dark:border-white/[0.105] dark:bg-white/[0.024]">
                <SidebarMenu className="gap-0 divide-y divide-slate-900/[0.065] group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:divide-y-0 dark:divide-white/[0.075]">
                  {group.items.map((item) => {
                    const active = isActivePath(pathname, item.href)
                    const isCreatorSpace = item.href === '/creator-space'
                    const hasUnreadShortcuts = isCreatorSpace && unreadRows.length > 0

                    return (
                      <SidebarMenuItem key={item.href}>
                        <div className="flex items-center px-1.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
                          {item.disabledReason ? (
                            <SidebarMenuButton
                              type="button"
                              aria-disabled="true"
                              aria-label={`${item.label} — ${item.disabledReason}`}
                              tooltip={`${item.label} — ${item.disabledReason}`}
                              className="h-auto cursor-not-allowed gap-2.5 rounded-xl px-2 py-3 text-[14.5px] font-semibold opacity-55 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 hover:bg-transparent md:gap-2 md:px-1.5 md:py-2.5 md:text-[13px] aria-disabled:pointer-events-auto"
                            >
                              <item.icon className="size-[17px] shrink-0 stroke-[1.85] text-slate-500 dark:text-[#8e929f]" />
                              <span className="truncate whitespace-nowrap text-zinc-900 group-data-[collapsible=icon]:hidden dark:text-zinc-50">{item.label}</span>
                              <span className="ml-auto shrink-0 text-[10px] font-medium whitespace-nowrap text-slate-500 group-data-[collapsible=icon]:hidden dark:text-[#8e929f]">
                                coming soon
                              </span>
                            </SidebarMenuButton>
                          ) : (
                            <SidebarMenuButton
                              asChild
                              tooltip={item.label}
                              isActive={active}
                              className="relative h-auto flex-1 gap-2.5 rounded-xl bg-transparent px-2 py-3 text-[14.5px] group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:overflow-visible group-data-[collapsible=icon]:data-[active=true]:bg-sidebar-accent hover:bg-slate-900/[0.035] data-[active=true]:bg-transparent md:py-2.5 md:text-[13.5px] dark:hover:bg-white/[0.04]"
                            >
                              <Link href={item.href} onClick={() => setOpenMobile(false)}>
                                <item.icon
                                  className={cn(
                                    'size-[17px] shrink-0 stroke-[1.9]',
                                    active
                                      ? 'text-zinc-950 dark:text-zinc-50'
                                      : 'text-slate-500 dark:text-[#8e929f]',
                                  )}
                                />
                                <span
                                  className={cn(
                                    'truncate text-zinc-950 group-data-[collapsible=icon]:hidden dark:text-zinc-50',
                                    active ? 'font-bold' : 'font-semibold',
                                  )}
                                >
                                  {item.label}
                                </span>
                                {!hasUnreadShortcuts && active && (
                                  <span className="ml-auto size-1.5 shrink-0 rounded-full bg-zinc-950 group-data-[collapsible=icon]:hidden dark:bg-zinc-50" />
                                )}
                                {isCreatorSpace && totalUnreadCount > 0 && (
                                  <span className="pointer-events-none absolute -top-0.5 -right-0.5 hidden h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-none font-bold text-white group-data-[collapsible=icon]:flex">
                                    {totalUnreadCount}
                                  </span>
                                )}
                              </Link>
                            </SidebarMenuButton>
                          )}

                          {hasUnreadShortcuts && (
                            <button
                              type="button"
                              aria-label={unreadExpanded ? 'Tutup daftar diskusi belum dibaca' : 'Buka daftar diskusi belum dibaca'}
                              aria-expanded={unreadExpanded}
                              onClick={() => setUnreadExpanded((v) => !v)}
                              className="mr-1.5 ml-1 flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-slate-900/[0.05] px-2 transition-colors hover:bg-slate-900/[0.08] group-data-[collapsible=icon]:hidden dark:bg-white/[0.055] dark:hover:bg-white/[0.09]"
                            >
                              {totalUnreadCount > 0 && (
                                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-none font-bold text-white">
                                  {totalUnreadCount}
                                </span>
                              )}
                              <ChevronDown
                                className={cn(
                                  'size-3.5 text-slate-500 transition-transform duration-200 dark:text-[#8e929f]',
                                  unreadExpanded && 'rotate-180',
                                )}
                              />
                            </button>
                          )}
                        </div>

                        {isCreatorSpace && (
                          <CreatorSpaceSidebarUnreadSection
                            mode="staff"
                            unreadRows={unreadRows}
                            totalUnreadCount={totalUnreadCount}
                            expanded={unreadExpanded}
                            onToggleExpanded={() => setUnreadExpanded((v) => !v)}
                            onNavigate={() => setOpenMobile(false)}
                          />
                        )}
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </div>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="pt-3">
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
