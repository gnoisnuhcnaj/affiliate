'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'

const NAV_ITEMS = [
  { href: '/', label: 'Overview' },
  { href: '/gallery', label: 'Gallery' },
  { href: '/collections', label: 'Koleksi' },
  { href: '/tracker', label: 'Posting Tracker' },
  { href: '/hunting', label: 'Viral Hunting' },
  { href: '/accounts', label: 'Akun Hermes' },
]

export function AppSidebar() {
  const pathname = usePathname()

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-muted/30">
      <div className="p-5">
        <h1 className="text-base font-semibold tracking-tight">Affiliate LivouGroup</h1>
        <p className="text-xs text-muted-foreground">Threads affiliate command center</p>
      </div>
      <Separator />
      <nav className="flex flex-col gap-1 p-3">
        {NAV_ITEMS.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
          return (
            <Button
              key={item.href}
              variant={active ? 'secondary' : 'ghost'}
              className="justify-start"
              asChild
            >
              <Link href={item.href}>{item.label}</Link>
            </Button>
          )
        })}
      </nav>
    </aside>
  )
}
