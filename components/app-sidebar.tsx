'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'

import { BookOpenText, Clapperboard, ContactRound, Flame, Images, LayoutDashboard, Package, Share2, UploadCloud, UsersRound } from 'lucide-react'
import { useCurrentUser } from '@/hooks/use-current-user'
import { NavUser } from './nav-user'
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
          <Image src="/livougroup-logo.png" alt="LIVOUgroup" width={701} height={111} className="h-auto w-32 shrink-0 dark:invert group-data-[collapsible=icon]:w-8" />
          <span className="text-sm text-muted-foreground group-data-[collapsible=icon]:hidden">Affiliate</span>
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
    <Sidebar collapsible="icon" mobileReveal mobileSide="right" mobileClassName="data-[side=right]:w-[min(18rem,80vw)] max-w-[80vw] overscroll-contain pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none" {...props}>
      <SidebarHeader>
        <SidebarBrand />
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
