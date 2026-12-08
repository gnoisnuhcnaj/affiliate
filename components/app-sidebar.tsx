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
    <div className="flex items-center justify-between gap-1 px-1 py-0.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
      <div className="flex min-w-0 items-center gap-2 group-data-[collapsible=icon]:hidden">
        <Image src="/livougroup-logo.png" alt="LIVOUgroup" width={701} height={111} className="h-auto w-28 shrink-0 dark:invert" />
        <span className="truncate text-sm text-muted-foreground">Affiliate</span>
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
    <Sidebar collapsible="icon" mobileReveal mobileSide="right" mobileClassName="data-[side=right]:w-[min(18rem,80vw)] max-w-[80vw] overscroll-contain pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none" {...props}>
      <SidebarHeader>
        <SidebarBrand />
      </SidebarHeader>
      <SidebarContent className="gap-6">
        {visibleGroups.map((group) => (
          <SidebarGroup key={group.label} className="py-0">
            <SidebarGroupLabel className="h-6 px-1.5 text-[10px] font-semibold tracking-[0.08em] text-sidebar-foreground/50 uppercase">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <div className="overflow-hidden rounded-2xl border border-sidebar-border/75 bg-sidebar-accent/25 p-1 group-data-[collapsible=icon]:rounded-none group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:p-0">
                <SidebarMenu>
                  {group.items.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      {item.disabledReason ? <SidebarMenuButton
                        type="button"
                        aria-disabled="true"
                        aria-label={`${item.label} — ${item.disabledReason}`}
                        tooltip={`${item.label} — ${item.disabledReason}`}
                        className="cursor-not-allowed opacity-70 aria-disabled:pointer-events-auto"
                      >
                        <item.icon />
                        <span className="truncate whitespace-nowrap">{item.label}</span>
                        <span className="ml-auto shrink-0 whitespace-nowrap text-[10px] font-normal text-sidebar-foreground/55 group-data-[collapsible=icon]:hidden">coming soon</span>
                      </SidebarMenuButton> : <SidebarMenuButton
                        asChild
                        tooltip={item.label}
                        isActive={isActivePath(pathname, item.href)}
                        className={cn('relative', item.href === '/creator-space' && unreadRows.length > 0 && 'pr-8')}
                      >
                        <Link href={item.href} onClick={() => setOpenMobile(false)}>
                          <item.icon />
                          <span>{item.label}</span>
                          {item.href === '/creator-space' && totalUnreadCount > 0 && (
                            <span className="pointer-events-none absolute -top-0.5 -right-0.5 hidden h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-none font-bold text-white group-data-[collapsible=icon]:flex">
                              {totalUnreadCount}
                            </span>
                          )}
                        </Link>
                      </SidebarMenuButton>}
                      {item.href === '/creator-space' && unreadRows.length > 0 && (
                        <button
                          type="button"
                          aria-label={unreadExpanded ? 'Tutup daftar diskusi belum dibaca' : 'Buka daftar diskusi belum dibaca'}
                          onClick={() => setUnreadExpanded((v) => !v)}
                          className="absolute top-1.5 right-1 flex size-6 items-center justify-center rounded-md text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground group-data-[collapsible=icon]:hidden"
                        >
                          <ChevronDown className={cn('size-3.5 transition-transform duration-200', unreadExpanded && 'rotate-180')} />
                        </button>
                      )}
                      {item.href === '/creator-space' && (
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
                  ))}
                </SidebarMenu>
              </div>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
