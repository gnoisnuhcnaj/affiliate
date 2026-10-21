import type { Metadata } from 'next'
import { InvitationJoinForm } from '@/components/invitation-join-form'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Gabung — Affiliate LivouGroup',
  robots: { index: false, follow: false, noarchive: true },
  referrer: 'no-referrer',
}

export default function JoinPage() {
  return <main className="flex min-h-svh items-center justify-center p-4"><InvitationJoinForm /></main>
}
