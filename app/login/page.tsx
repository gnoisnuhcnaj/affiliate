import { Suspense } from 'react'
import { LoginForm } from '@/components/login-form'
import { dashboardAuthEnabled, warnAuthDisabled } from '@/lib/dashboard-auth'

export const metadata = { title: 'Masuk — Affiliate LivouGroup' }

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
