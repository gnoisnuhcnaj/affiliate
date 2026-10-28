'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { BookOpenText, Clapperboard, ContactRound, Flame, GalleryVerticalEnd, Images, LayoutDashboard, Package, Share2, UploadCloud, UsersRound, X } from 'lucide-react'
import { useCurrentUser } from '@/hooks/use-current-user'
import { NavUser } from './nav-user'
import { Button } from '@/components/ui/button'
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
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg">
          <div className="bg-sidebar-primary text-sidebar-primary-foreground flex size-8 items-center justify-center rounded-lg">
            <GalleryVerticalEnd className="size-4" />
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">Affiliate LivouGroup</span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname()
  const { user } = useCurrentUser()
  const { setOpenMobile } = useSidebar()

  // Hide inaccessible destinations even while identity is still loading.
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      !!user && hasPagePermission(user, item.href, 'view'),
    ),
  })).filter((group) => group.items.length > 0)

  return (
    <Sidebar collapsible="icon" mobileSide="right" mobileClassName="data-[side=right]:w-[min(18rem,80vw)] max-w-[80vw] overscroll-contain pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none" {...props}>
      <SidebarHeader>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1"><SidebarBrand /></div>
          <Button type="button" variant="ghost" size="icon" className="shrink-0 md:hidden" aria-label="Tutup navigasi" onClick={() => setOpenMobile(false)}><X aria-hidden="true" /></Button>
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-4">
        {visibleGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    {item.disabledReason ? <SidebarMenuButton
                      type="button"
                      aria-disabled="true"
                      aria-label={`${item.label} — ${item.disabledReason}`}
                      tooltip={`${item.label} — ${item.disabledReason}`}
                      className="cursor-not-allowed aria-disabled:pointer-events-auto"
                    >
                      <item.icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton> : <SidebarMenuButton
                      asChild
                      tooltip={item.label}
                      isActive={isActivePath(pathname, item.href)}
                    >
                      <Link href={item.href} onClick={() => setOpenMobile(false)}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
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
