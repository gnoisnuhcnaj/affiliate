import { Suspense } from 'react'
import { FreelancerLoginForm } from '@/components/freelancer-login-form'
import { dashboardAuthEnabled } from '@/lib/dashboard-auth'

export const dynamic = 'force-dynamic'

export default function FreelanceLoginPage() {
  return <main className="flex min-h-dvh items-center justify-center p-4"><Suspense><FreelancerLoginForm authEnabled={dashboardAuthEnabled()} /></Suspense></main>
}
