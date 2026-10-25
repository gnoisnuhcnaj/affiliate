import { Suspense } from 'react'
import { CreatorLoginForm } from '@/components/creator-login-form'
import { dashboardAuthEnabled } from '@/lib/dashboard-auth'

export const dynamic = 'force-dynamic'

export default function LegacyCreatorLoginPage() {
  return <main className="flex min-h-dvh items-center justify-center p-4"><Suspense><CreatorLoginForm authEnabled={dashboardAuthEnabled()} /></Suspense></main>
}
