'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { toast } from 'sonner'

import { BookOpenText, Clapperboard, ContactRound, Flame, GalleryVerticalEnd, Images, LayoutDashboard, LogOut, MoonIcon, Package, Share2, SunIcon, UploadCloud, UsersRound } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { clearCurrentUserCache, useCurrentUser } from '@/hooks/use-current-user'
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

const initialsOf = (name: string) =>
  name
    .trim()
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
  const router = useRouter()
  const { setTheme } = useTheme()

  /**
   * Reads the DOM, not `resolvedTheme`.
   *
   * next-themes resolves the theme in a pre-paint script and writes `.dark` on
   * <html>; `resolvedTheme` only catches up on a later render, so on the first
   * click it can still be undefined — which made the button a no-op for anyone
   * already on dark. The class IS what the user sees, so toggling from it can
   * never disagree with the screen.
   */
  const toggleTheme = () =>
    setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')

  const logout = async () => {
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' })
      if (!res.ok) {
        toast.error('Gagal logout')
        return
      }
      // Drop the cached identity so the next login doesn't inherit this
      // member's sidebar state.
      clearCurrentUserCache()
      router.replace('/login')
    } catch {
      toast.error('Gagal logout')
    }
  }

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

      {/* Account controls, moved down here from the site header that no longer
          exists. Kept as menu buttons so they inherit the rail's icon sizing
          and tooltips instead of floating as stray buttons. */}
      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Ganti tema" onClick={toggleTheme}>
          {/* Both the icon and the label are chosen by CSS, not by
              `resolvedTheme`.

              next-themes cannot know the theme during SSR — it reads
              localStorage in the inline script that runs before paint — so
              `resolvedTheme` is undefined on the server and the first client
              render. Branching on it rendered "Mode gelap" on the server and
              "Mode terang" in the browser for anyone on dark, which is a
              hydration mismatch React recovers from by re-rendering this tree.

              The `dark:` variant is exactly equivalent here: next-themes sets
              `.dark` on <html> from the same resolved value, so CSS picks the
              right half before React even hydrates — no flicker, no state, no
              effect. Both halves are always rendered; `display: none` keeps the
              hidden one out of the accessibility tree. */}
          <SunIcon className="dark:hidden" aria-hidden="true" />
          <MoonIcon className="hidden dark:block" aria-hidden="true" />
          <span className="dark:hidden">Mode gelap</span>
          <span className="hidden dark:block">Mode terang</span>
        </SidebarMenuButton>
      </SidebarMenuItem>

      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Keluar" onClick={() => void logout()}>
          <LogOut aria-hidden="true" />
          <span>Keluar</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname()
  const { user } = useCurrentUser()

  // Disabled placeholders are visible but grant no navigation or page access.
  // user === null (dev fail-open / still loading) sees everything.
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      item.disabledReason || canAccessPage(user?.allowedPages, user?.role ?? 'viewer', item.href),
    ),
  })).filter((group) => group.items.length > 0)

  return (
    <Sidebar collapsible="icon" {...props}>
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
                      <Link href={item.href}>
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
