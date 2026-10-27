import Link from 'next/link'
import { requireDashboardSession } from '@/lib/page-access'
import { Button } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

export default async function AccessDeniedPage() {
  await requireDashboardSession()
  return <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-4 text-center">
    <h1 className="text-xl font-semibold">Akses belum tersedia</h1>
    <p className="text-sm text-muted-foreground">Hubungi Founder untuk memberikan akses halaman pada akun Anda.</p>
    <Button variant="outline" asChild><Link href="/login">Kembali ke login</Link></Button>
  </main>
}
