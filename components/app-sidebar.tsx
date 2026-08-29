'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import {
  BookOpenText,
  Flame,
  FolderKanban,
  GalleryVerticalEnd,
  Images,
  LayoutDashboard,
  Package,
  Share2,
  UploadCloud,
  Users,
  UsersRound,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { useCurrentUser } from '@/hooks/use-current-user'
import { canAccessPage, PAGE_GROUPS } from '@/lib/pages'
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
} from '@/components/ui/sidebar'

export interface NavItem {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string }>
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
  '/collections': FolderKanban,
  '/uploaded': UploadCloud,
  '/tracker': Share2,
  '/hunting': Flame,
  '/accounts': Users,
  '/team': UsersRound,
  '/docs': BookOpenText,
}

const OverviewItem: NavItem = { href: '/', label: 'Overview', icon: LayoutDashboard }
const DocsItem: NavItem = { href: '/docs', label: 'Documentation', icon: BookOpenText }

/**
 * Single source of truth for the app's navigation — consumed by the sidebar
 * and the site header. Page keys/labels come from the governed registry
 * (lib/pages.ts, ADR-0011); Overview and /docs are ungoverned and always shown.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: PAGE_GROUPS[0].label,
    items: [OverviewItem, ...PAGE_GROUPS[0].pages.map((p) => ({ href: p.key, label: p.label, icon: NAV_ICONS[p.key] }))],
  },
  {
    label: PAGE_GROUPS[1].label,
    items: PAGE_GROUPS[1].pages.map((p) => ({ href: p.key, label: p.label, icon: NAV_ICONS[p.key] })),
  },
  {
    label: PAGE_GROUPS[2].label,
    items: [...PAGE_GROUPS[2].pages.map((p) => ({ href: p.key, label: p.label, icon: NAV_ICONS[p.key] })), DocsItem],
  },
]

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

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?'

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' }

/**
 * The logged-in staff member (ADR-0010): identity is established by the login
 * itself — display only, no switching. Logout lives in the site header. A 401
 * from /api/auth/identity (archived member / expired session) redirects to
 * /login via useCurrentUser.
 */
function NavUser() {
  const { user } = useCurrentUser()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" className="cursor-default">
          <Avatar className="size-8 rounded-lg">
            <AvatarFallback className="rounded-lg">{initialsOf(user?.name ?? 'Livou')}</AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{user?.name ?? 'Tidak masuk'}</span>
            <span className="truncate text-xs text-muted-foreground">
              {user ? (ROLE_LABEL[user.role] ?? user.role) : 'Mode terbuka (dev)'}
            </span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname()
  const { user } = useCurrentUser()

  // Filter a derived copy — NAV_GROUPS itself feeds the site header titles.
  // user === null (dev fail-open / still loading) sees everything.
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      canAccessPage(user?.allowedPages, user?.role ?? 'viewer', item.href),
    ),
  })).filter((group) => group.items.length > 0)

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarBrand />
      </SidebarHeader>
      <SidebarContent>
        {visibleGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      tooltip={item.label}
                      isActive={isActivePath(pathname, item.href)}
                    >
                      <Link href={item.href}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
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
