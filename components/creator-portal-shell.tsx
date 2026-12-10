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
  SidebarGroupLabel,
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

const PANEL_SYSTEM_FONT =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, "Inter", "Segoe UI", Roboto, sans-serif'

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

  const toggleLightDark = () => {
    const currentlyDark =
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark')
    setTheme(currentlyDark ? 'light' : 'dark')
  }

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
        <div className="flex items-center justify-between gap-2 px-1 py-0.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                type="button"
                size="lg"
                aria-label="Menu akun creator"
                tooltip={name}
                className="h-auto min-w-0 flex-1 gap-2.5 bg-transparent p-1 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 hover:bg-transparent active:bg-transparent data-[active=true]:bg-transparent data-[state=open]:bg-transparent"
              >
                <Avatar className="size-8.5 shrink-0 rounded-full group-data-[collapsible=icon]:size-8">
                  <AvatarFallback className="rounded-full bg-slate-900/[0.07] text-xs font-bold text-zinc-900 dark:bg-white/[0.08] dark:text-zinc-50">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                  <span className="truncate text-[14px] font-semibold text-zinc-900 dark:text-zinc-50">
                    {name}
                  </span>
                  <span className="mt-0.5 truncate text-[11.5px] text-slate-500 dark:text-[#8e929f]">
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
                onSelect={(e) => {
                  e.preventDefault()
                  void logout()
                }}
              >
                <LogOut aria-hidden="true" />
                {loggingOut ? 'Keluar…' : 'Keluar'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="flex shrink-0 items-center gap-1 group-data-[collapsible=icon]:hidden">
            <button
              type="button"
              aria-label="Ubah tema terang atau gelap"
              onClick={toggleLightDark}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:text-zinc-900 active:scale-95 dark:text-[#8e929f] dark:hover:text-zinc-50"
            >
              <Sun aria-hidden="true" className="size-[18.5px] stroke-[1.85] dark:hidden" />
              <Moon aria-hidden="true" className="hidden size-[18.5px] stroke-[1.85] dark:block" />
            </button>
            <button
              type="button"
              aria-label="Keluar"
              disabled={loggingOut}
              onClick={() => void logout()}
              className="flex size-8 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:text-zinc-900 active:scale-95 disabled:opacity-50 dark:text-[#8e929f] dark:hover:text-zinc-50"
            >
              <LogOut aria-hidden="true" className="size-[19px] stroke-[1.85]" />
            </button>
          </div>
        </div>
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
      mobileSide="left"
      style={{ fontFamily: PANEL_SYSTEM_FONT }}
      mobileClassName="max-w-[80vw] overscroll-contain px-2 pt-[max(0.85rem,env(safe-area-inset-top))] pb-[max(0.85rem,env(safe-area-inset-bottom))] motion-reduce:animate-none"
    >
      <SidebarHeader className="pb-2">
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
            {open ? (
              <PanelLeftClose className="size-4" />
            ) : (
              <PanelLeftOpen className="size-4" />
            )}
          </button>
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-5 px-2 group-data-[collapsible=icon]:gap-2 group-data-[collapsible=icon]:px-2">
        <SidebarGroup className="p-0">
          <SidebarGroupLabel className="h-auto px-1.5 pb-2 text-[10.5px] leading-none font-semibold tracking-[0.08em] text-slate-500 uppercase group-data-[collapsible=icon]:hidden dark:text-[#6e7280]">
            Creator
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <div className="overflow-hidden rounded-[20px] border border-slate-900/[0.085] bg-white group-data-[collapsible=icon]:overflow-visible group-data-[collapsible=icon]:rounded-none group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent dark:border-white/[0.105] dark:bg-white/[0.024]">
              <SidebarMenu className="gap-0 group-data-[collapsible=icon]:items-center">
                <SidebarMenuItem>
                  <div className="flex items-center px-1.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
                    <SidebarMenuButton
                      asChild
                      isActive
                      tooltip="Creator Space"
                      className="relative h-auto flex-1 gap-2.5 rounded-xl bg-transparent px-2 py-3 text-[14.5px] group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:overflow-visible group-data-[collapsible=icon]:data-[active=true]:bg-sidebar-accent hover:bg-slate-900/[0.035] data-[active=true]:bg-transparent md:py-2.5 md:text-[13.5px] dark:hover:bg-white/[0.04]"
                    >
                      <Link
                        href="/creator-space"
                        onClick={() => setOpenMobile(false)}
                      >
                        <Clapperboard className="size-[17px] shrink-0 stroke-[1.9] text-zinc-950 dark:text-zinc-50" />
                        <span className="truncate font-bold text-zinc-950 group-data-[collapsible=icon]:hidden dark:text-zinc-50">
                          Creator Space
                        </span>
                        {unreadRows.length === 0 && (
                          <span className="ml-auto size-1.5 shrink-0 rounded-full bg-zinc-950 group-data-[collapsible=icon]:hidden dark:bg-zinc-50" />
                        )}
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
            </div>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="p-0">
          <SidebarGroupLabel className="h-auto px-1.5 pb-2 text-[10.5px] leading-none font-semibold tracking-[0.08em] text-slate-500 uppercase group-data-[collapsible=icon]:hidden dark:text-[#6e7280]">
            Workspace
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <div className="overflow-hidden rounded-[20px] border border-slate-900/[0.085] bg-white group-data-[collapsible=icon]:overflow-visible group-data-[collapsible=icon]:rounded-none group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent dark:border-white/[0.105] dark:bg-white/[0.024]">
              <SidebarMenu className="gap-0 divide-y divide-slate-900/[0.065] group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:divide-y-0 dark:divide-white/[0.075]">
                <SidebarMenuItem>
                  <div className="flex items-center px-1.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
                    <SidebarMenuButton
                      type="button"
                      aria-disabled="true"
                      aria-label="Commission — Belum tersedia untuk dibuka"
                      tooltip="Commission — coming soon"
                      className="h-auto cursor-not-allowed gap-2.5 rounded-xl px-2 py-3 text-[14.5px] font-semibold opacity-55 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 hover:bg-transparent md:py-2.5 md:text-[13.5px] aria-disabled:pointer-events-auto"
                    >
                      <Wallet className="size-[17px] shrink-0 stroke-[1.85] text-slate-500 dark:text-[#8e929f]" />
                      <span className="truncate whitespace-nowrap text-zinc-900 group-data-[collapsible=icon]:hidden dark:text-zinc-50">
                        Commission
                      </span>
                      <span className="ml-auto shrink-0 text-[10.5px] font-medium whitespace-nowrap text-slate-500 group-data-[collapsible=icon]:hidden dark:text-[#8e929f]">
                        coming soon
                      </span>
                    </SidebarMenuButton>
                  </div>
                </SidebarMenuItem>

                <SidebarMenuItem>
                  <div className="flex items-center px-1.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
                    <SidebarMenuButton
                      type="button"
                      aria-disabled="true"
                      aria-label="Performance — Belum tersedia untuk dibuka"
                      tooltip="Performance — coming soon"
                      className="h-auto cursor-not-allowed gap-2.5 rounded-xl px-2 py-3 text-[14.5px] font-semibold opacity-55 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 hover:bg-transparent md:py-2.5 md:text-[13.5px] aria-disabled:pointer-events-auto"
                    >
                      <TrendingUp className="size-[17px] shrink-0 stroke-[1.85] text-slate-500 dark:text-[#8e929f]" />
                      <span className="truncate whitespace-nowrap text-zinc-900 group-data-[collapsible=icon]:hidden dark:text-zinc-50">
                        Performance
                      </span>
                      <span className="ml-auto shrink-0 text-[10.5px] font-medium whitespace-nowrap text-slate-500 group-data-[collapsible=icon]:hidden dark:text-[#8e929f]">
                        coming soon
                      </span>
                    </SidebarMenuButton>
                  </div>
                </SidebarMenuItem>
              </SidebarMenu>
            </div>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="pt-3">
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
            <div className="flex flex-col gap-4 px-4 py-4 has-[.cs-liquid-surface]:p-0 md:gap-6 md:py-5 lg:px-5">
              {children}
            </div>
          </div>
        </div>
      </MobileNavigationInset>
    </SidebarProvider>
  )
}
