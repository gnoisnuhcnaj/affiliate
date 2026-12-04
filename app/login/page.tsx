import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { LoginForm } from '@/components/login-form'
import { dashboardAuthEnabled, warnAuthDisabled } from '@/lib/dashboard-auth'
import { resolveSessionMember } from '@/lib/api-auth-middleware'
import { safeLoginRedirect } from '@/lib/auth/request-security'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { initialOwnerSetupStatus } from '@/lib/auth/initial-setup'

export const metadata = { title: 'Masuk — Affiliate LivouGroup' }

// MUST be rendered per request. Without this, Next prerenders the page at build
// time and freezes `authEnabled` to whatever the build environment had — and
// the build has no SESSION_SECRET, so the page ships with authEnabled=false and
// a permanent "mode terbuka (dev)" warning that is simply wrong.
//
// The prerendered copy is then served for a year (s-maxage=31536000), so the
// wrong warning survives even after the env is configured.
export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ realm?: string; next?: string }> }) {
  const { realm, next } = await searchParams
  if (next && realm !== 'creator') {
    const target = safeLoginRedirect(next)
    if (target !== '/login' && !target.startsWith('/login?') && !target.startsWith('/login/')) {
      const { member, response } = await resolveSessionMember()
      if (member && !response) redirect(target)
    }
  }
  warnAuthDisabled()
  const authEnabled = dashboardAuthEnabled()
  const setupAvailable = await initialOwnerSetupStatus() === 'available'

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <Suspense>
        <LoginForm authEnabled={authEnabled} initialRealm={realm === 'creator' ? 'creator' : null} />
      </Suspense>
      {setupAvailable && <Button asChild variant="outline"><Link href="/setup">Daftarkan admin pertama</Link></Button>}
    </main>
  )
}
