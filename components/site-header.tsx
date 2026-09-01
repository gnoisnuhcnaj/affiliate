'use client'

import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { isActivePath, NAV_GROUPS } from '@/components/app-sidebar'
import { clearCurrentUserCache } from '@/hooks/use-current-user'
import { ThemeToggle } from './theme-toggle'

export function SiteHeader() {
  const pathname = usePathname()
  const router = useRouter()
  const current = NAV_GROUPS.flatMap((g) => g.items).find((i) => isActivePath(pathname, i.href))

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
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-(--header-height)">
      <div className="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-4" />
        <h1 className="text-base font-medium">{current?.label ?? 'Affiliate LivouGroup'}</h1>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={logout}>
            Keluar
          </Button>
        </div>
      </div>
    </header>
  )
}
