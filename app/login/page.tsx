import { Suspense } from 'react'
import { LoginForm } from '@/components/login-form'
import { dashboardAuthEnabled, warnAuthDisabled } from '@/lib/dashboard-auth'

export const metadata = { title: 'Masuk — Affiliate LivouGroup' }

// MUST be rendered per request. Without this, Next prerenders the page at build
// time and freezes `authEnabled` to whatever the build environment had — and
// the build has no SESSION_SECRET, so the page ships with authEnabled=false and
// a permanent "mode terbuka (dev)" warning that is simply wrong.
//
// The prerendered copy is then served for a year (s-maxage=31536000), so the
// wrong warning survives even after the env is configured.
export const dynamic = 'force-dynamic'

export default function LoginPage() {
  warnAuthDisabled()
  const authEnabled = dashboardAuthEnabled()

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6">
      <Suspense>
        <LoginForm authEnabled={authEnabled} />
      </Suspense>
    </main>
  )
}
