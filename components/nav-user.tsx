'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { LogOut, Monitor, Moon, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { clearCurrentUserCache, useCurrentUser } from '@/hooks/use-current-user'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'

const THEMES = [
  { value: 'light', label: 'Terang', icon: Sun },
  { value: 'dark', label: 'Gelap', icon: Moon },
  { value: 'system', label: 'Sistem', icon: Monitor },
] as const
const isTheme = (value: string) => THEMES.some(option => option.value === value)

/** Account actions live in the sidebar footer, with bare theme + exit icons on the right. */
export function NavUser() {
  const { user } = useCurrentUser()
  const { theme, setTheme } = useTheme()
  const { isMobile } = useSidebar()
  const router = useRouter()
  const logoutPending = useRef(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  // Theme selection is rendered only inside client-opened portals, never in SSR markup.
  const selectedTheme = theme && isTheme(theme) ? theme : ''
  const name = user?.name ?? 'Tidak masuk'
  const role = user ? user.accountLevel === 'founder' ? 'Founder' : user.accountLevel === 'admin' ? 'Admin' : 'User' : 'Memuat identitas…'
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('') || '?'
  const changeTheme = (value: string) => { if (isTheme(value)) setTheme(value) }
  const toggleLightDark = () => {
    const currentlyDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
    setTheme(currentlyDark ? 'light' : 'dark')
  }

  const logout = async () => {
    if (logoutPending.current) return
    logoutPending.current = true
    setLoggingOut(true)
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) { toast.error('Gagal logout'); return }
      clearCurrentUserCache()
      router.replace('/login')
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
                aria-label="Menu akun"
                tooltip={name}
                className="h-auto min-w-0 flex-1 gap-2.5 bg-transparent p-1 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 hover:bg-transparent active:bg-transparent data-[active=true]:bg-transparent data-[state=open]:bg-transparent"
              >
                <Avatar className="size-8.5 shrink-0 rounded-full group-data-[collapsible=icon]:size-8">
                  <AvatarFallback className="rounded-full bg-slate-900/[0.07] text-xs font-bold text-zinc-900 dark:bg-white/[0.08] dark:text-zinc-50">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="grid min-w-0 flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                  <span className="truncate text-[14px] font-semibold text-zinc-900 dark:text-zinc-50">{name}</span>
                  <span className="mt-0.5 truncate text-[11.5px] text-slate-500 dark:text-[#8e929f]">{role}</span>
                </div>
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent side={isMobile ? 'top' : 'right'} align="end" sideOffset={8} className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel><span className="block truncate text-sm font-medium text-foreground">{name}</span><span className="block truncate font-normal">{user?.username ? `@${user.username} · ${role}` : role}</span></DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={selectedTheme} onValueChange={changeTheme} aria-label="Tampilan">
                <DropdownMenuLabel>Tampilan</DropdownMenuLabel>
                {THEMES.map(option => <DropdownMenuRadioItem key={option.value} value={option.value}><option.icon aria-hidden="true" />{option.label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={loggingOut} onSelect={event => { event.preventDefault(); void logout() }}><LogOut aria-hidden="true" />{loggingOut ? 'Logging out…' : 'Log out'}</DropdownMenuItem>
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
              aria-label="Log out"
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
