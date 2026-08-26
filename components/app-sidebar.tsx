'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  BookOpenText,
  Check,
  ChevronsUpDown,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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

interface MemberOption {
  id: string
  name: string
  type: string
  status?: string
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?'

/**
 * Lightweight identity switcher: who is working right now. Attribution only —
 * there are no per-person permissions behind this menu.
 */
function NavUser({ isMobile }: { isMobile: boolean }) {
  const router = useRouter()
  const [current, setCurrent] = useState<MemberOption | null>(null)
  const [members, setMembers] = useState<MemberOption[]>([])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const [identityRes, teamRes] = await Promise.all([fetch('/api/auth/identity'), fetch('/api/team')])
        const identity = (await identityRes.json().catch(() => null)) as { member?: MemberOption | null } | null
        const team = (await teamRes.json().catch(() => null)) as { members?: MemberOption[] } | null
        if (!alive) return
        setCurrent(identity?.member ?? null)
        setMembers((team?.members ?? []).filter((m) => m.status === 'active'))
      } catch {
        // Identity stays unset on failure — attribution is optional.
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const pickMember = async (memberId: string) => {
    try {
      const res = await fetch('/api/auth/identity', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ memberId }),
      })
      if (!res.ok) {
        toast.error('Gagal mengganti identitas')
        return
      }
      const data = (await res.json().catch(() => null)) as { member?: MemberOption } | null
      setCurrent(data?.member ?? null)
      toast.success(`Identitas: ${data?.member?.name ?? ''}`)
      router.refresh()
    } catch {
      toast.error('Gagal mengganti identitas')
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg">{initialsOf(current?.name ?? 'Livou')}</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{current?.name ?? 'Pilih identitas'}</span>
                <span className="truncate text-xs">{current ? (current.type === 'agent' ? 'Agent' : 'Staff') : 'Siapa yang bekerja?'}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-fit min-w-56 rounded-lg"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel>Ganti identitas</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {members.length === 0 && <DropdownMenuItem disabled>Belum ada anggota tim aktif</DropdownMenuItem>}
              {members.map((m) => (
                <DropdownMenuItem key={m.id} onSelect={() => void pickMember(m.id)}>
                  {m.name}
                  {m.type === 'agent' && <span className="text-muted-foreground ml-auto text-xs">Agent</span>}
                  {current?.id === m.id && <Check className="ml-auto size-4" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname()
  const { isMobile } = useSidebar()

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
        <NavUser isMobile={isMobile} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
