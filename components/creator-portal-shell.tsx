'use client'

import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import {
  ChevronDown,
  Clapperboard,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { clearCurrentUserCache } from '@/hooks/use-current-user'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import { MobileNavigationInset } from './mobile-navigation'
import {
  CreatorSpaceSidebarUnreadSection,
  useCreatorSpaceUnreadInbox,
} from './creator-space-sidebar-inbox'

const THEMES = [
  { value: 'light', label: 'Terang', icon: Sun },
  { value: 'dark', label: 'Gelap', icon: Moon },
  { value: 'system', label: 'Sistem', icon: Monitor },
] as const

const isTheme = (value: string) => THEMES.some((option) => option.value === value)

function CreatorNavUser({ name }: { name: string }) {
  const { theme, setTheme } = useTheme()
  const { isMobile } = useSidebar()
  const router = useRouter()
  const logoutPending = useRef(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  const selectedTheme = theme && isTheme(theme) ? theme : ''
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'

  const logout = async () => {
    if (logoutPending.current) return
    logoutPending.current = true
    setLoggingOut(true)
    try {
      const response = await fetch('/api/creator-space/auth/logout', {
        method: 'POST',
      })
      if (!response.ok) {
        toast.error('Gagal logout')
        return
      }
      clearCurrentUserCache()
      router.replace('/creator-space/login')
      router.refresh()
    } catch {
      toast.error('Gagal logout')
    } finally {
      logoutPending.current = false
      setLoggingOut(false)
    }
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              type="button"
              size="lg"
              aria-label="Menu akun creator"
              tooltip={name}
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  Creator
                </span>
              </div>
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? 'top' : 'right'}
            align="end"
            sideOffset={8}
            className="w-60"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                <span className="block truncate text-sm font-medium text-foreground">
                  {name}
                </span>
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  Creator
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={selectedTheme}
              onValueChange={(val) => {
                if (isTheme(val)) setTheme(val)
              }}
              aria-label="Tampilan"
            >
              <DropdownMenuLabel>Tampilan</DropdownMenuLabel>
              {THEMES.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>
                  <option.icon aria-hidden="true" />
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={loggingOut}
              onSelect={(event) => {
                event.preventDefault()
                void logout()
              }}
            >
              <LogOut aria-hidden="true" />
              {loggingOut ? 'Logging out…' : 'Log out'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function CreatorSidebar({ name }: { name: string }) {
  const { open, toggleSidebar, setOpenMobile } = useSidebar()
  const [unreadExpanded, setUnreadExpanded] = useState(true)
  const { unreadRows, totalUnreadCount } = useCreatorSpaceUnreadInbox(
    'creator',
    true,
  )

  return (
    <Sidebar
      variant="inset"
      collapsible="icon"
      mobileReveal
      mobileSide="right"
      mobileClassName="data-[side=right]:w-[min(18rem,80vw)] max-w-[80vw] overscroll-contain pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none"
    >
      <SidebarHeader>
        <div className="flex items-center justify-between gap-1 px-1 py-0.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="flex min-w-0 items-center gap-2 group-data-[collapsible=icon]:hidden">
            <Image
              src="/livougroup-logo.png"
              alt="LIVOUgroup"
              width={701}
              height={111}
              className="h-auto w-28 shrink-0 dark:invert"
            />
            <span className="truncate text-sm text-muted-foreground">
              Affiliate
            </span>
          </div>

          <button
            type="button"
            aria-label={open ? 'Perkecil sidebar' : 'Perbesar sidebar'}
            title={open ? 'Perkecil sidebar' : 'Perbesar sidebar'}
            onClick={toggleSidebar}
            className="hidden size-7.5 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground md:flex"
          >
            {open ? (
              <PanelLeftClose className="size-4" />
            ) : (
              <PanelLeftOpen className="size-4" />
            )}
          </button>
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-6">
        <SidebarGroup>
          <SidebarGroupContent>
            <div className="divide-y divide-sidebar-border/60 overflow-hidden rounded-2xl border border-sidebar-border/75 bg-sidebar-accent/25 group-data-[collapsible=icon]:divide-y-0 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent">
              <SidebarMenu className="p-1 group-data-[collapsible=icon]:p-0">
                <SidebarMenuItem>
                  <div className="flex items-center">
                    <SidebarMenuButton
                      asChild
                      isActive
                      tooltip="Creator Space"
                      className="relative flex-1"
                    >
                      <Link
                        href="/creator-space"
                        onClick={() => setOpenMobile(false)}
                      >
                        <Clapperboard className="text-emerald-500" />
                        <span className="font-semibold">Creator Space</span>
                        <span className="size-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)] group-data-[collapsible=icon]:hidden" />
                        {totalUnreadCount > 0 && (
                          <span className="pointer-events-none absolute -top-0.5 -right-0.5 hidden h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-none font-bold text-white group-data-[collapsible=icon]:flex">
                            {totalUnreadCount}
                          </span>
                        )}
                      </Link>
                    </SidebarMenuButton>

                    {unreadRows.length > 0 && (
                      <button
                        type="button"
                        aria-label={
                          unreadExpanded
                            ? 'Tutup daftar diskusi belum dibaca'
                            : 'Buka daftar diskusi belum dibaca'
                        }
                        onClick={() => setUnreadExpanded((v) => !v)}
                        className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground group-data-[collapsible=icon]:hidden"
                      >
                        <ChevronDown
                          className={cn(
                            'size-3.5 transition-transform duration-200',
                            unreadExpanded && 'rotate-180',
                          )}
                        />
                      </button>
                    )}
                  </div>

                  <CreatorSpaceSidebarUnreadSection
                    mode="creator"
                    unreadRows={unreadRows}
                    totalUnreadCount={totalUnreadCount}
                    expanded={unreadExpanded}
                    onToggleExpanded={() => setUnreadExpanded((v) => !v)}
                    onNavigate={() => setOpenMobile(false)}
                  />
                </SidebarMenuItem>
              </SidebarMenu>

              <SidebarMenu className="p-1 group-data-[collapsible=icon]:p-0">
                <SidebarMenuItem>
                  <SidebarMenuButton
                    type="button"
                    aria-disabled="true"
                    aria-label="Commission — Belum tersedia untuk dibuka"
                    tooltip="Commission — coming soon"
                    className="cursor-not-allowed opacity-70 aria-disabled:pointer-events-auto"
                  >
                    <Wallet />
                    <span className="truncate whitespace-nowrap">Commission</span>
                    <span className="ml-auto shrink-0 whitespace-nowrap text-[10px] font-normal text-sidebar-foreground/55 group-data-[collapsible=icon]:hidden">
                      coming soon
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                <SidebarMenuItem>
                  <SidebarMenuButton
                    type="button"
                    aria-disabled="true"
                    aria-label="Performance — Belum tersedia untuk dibuka"
                    tooltip="Performance — coming soon"
                    className="cursor-not-allowed opacity-70 aria-disabled:pointer-events-auto"
                  >
                    <TrendingUp />
                    <span className="truncate whitespace-nowrap">Performance</span>
                    <span className="ml-auto shrink-0 whitespace-nowrap text-[10px] font-normal text-sidebar-foreground/55 group-data-[collapsible=icon]:hidden">
                      coming soon
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </div>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <CreatorNavUser name={name} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export function CreatorPortalShell({
  name,
  defaultOpen = true,
  children,
}: {
  name: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  return (
    <SidebarProvider
      defaultOpen={defaultOpen}
      className="overflow-x-clip"
      style={
        {
          '--sidebar-width': '16rem',
        } as CSSProperties
      }
    >
      <CreatorSidebar name={name} />
      <MobileNavigationInset>
        <div className="flex flex-1 flex-col">
          <div className="@container/main flex flex-1 flex-col">
            <div className="flex flex-col gap-4 px-4 py-4 md:gap-6 md:py-5 lg:px-5">
              {children}
            </div>
          </div>
        </div>
      </MobileNavigationInset>
    </SidebarProvider>
  )
}
