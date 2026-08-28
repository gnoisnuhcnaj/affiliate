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

/** Single source of truth for the app's navigation — consumed by the sidebar and the site header. */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operasi',
    items: [
      { href: '/', label: 'Overview', icon: LayoutDashboard },
      { href: '/content', label: 'Content', icon: Images },
      { href: '/brand-product', label: 'Brand Product', icon: Package },
      { href: '/collections', label: 'Koleksi', icon: FolderKanban },
    ],
  },
  {
    label: 'Monitoring',
    items: [
      { href: '/uploaded', label: 'Uploaded', icon: UploadCloud },
      { href: '/tracker', label: 'Posting Tracker', icon: Share2 },
      { href: '/hunting', label: 'Viral Hunting', icon: Flame },
    ],
  },
  {
    label: 'Sistem',
    items: [
      { href: '/accounts', label: 'Akun', icon: Users },
      { href: '/team', label: 'Tim', icon: UsersRound },
      { href: '/docs', label: 'Documentation', icon: BookOpenText },
    ],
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

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarBrand />
      </SidebarHeader>
      <SidebarContent>
        {NAV_GROUPS.map((group) => (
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
