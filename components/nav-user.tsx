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
const ROLE_LABEL: Record<string, string> = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' }
const isTheme = (value: string) => THEMES.some(option => option.value === value)

/** Account actions live behind the footer avatar, not a separate site header. */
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
  const role = user ? ROLE_LABEL[user.role] ?? user.role : 'Mode terbuka (dev)'
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('') || '?'
  const changeTheme = (value: string) => { if (isTheme(value)) setTheme(value) }

  const logout = async () => {
    if (logoutPending.current) return
    logoutPending.current = true
    setLoggingOut(true)
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) { toast.error('Gagal logout'); return }
      clearCurrentUserCache()
      router.replace('/login')
    } catch {
      toast.error('Gagal logout')
    } finally {
      logoutPending.current = false
      setLoggingOut(false)
    }
  }

  return <>
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton type="button" size="lg" aria-label="Menu akun" tooltip={name}>
              <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials}</AvatarFallback></Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">{name}</span><span className="truncate text-xs text-muted-foreground">{role}</span></div>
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
      </SidebarMenuItem>
    </SidebarMenu>
  </>
}
