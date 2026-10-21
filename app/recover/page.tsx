import type { Metadata } from 'next'
import { RecoveryForm } from '@/components/recovery-form'

type SearchParams = Promise<{ realm?: string | string[] }>

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Pemulihan akun — Affiliate LivouGroup',
  robots: { index: false, follow: false, noarchive: true },
  referrer: 'no-referrer',
}

export default async function RecoverPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const realm = params.realm === 'creator' ? 'creator' : 'staff'
  return <main className="flex min-h-svh items-center justify-center p-4"><RecoveryForm realm={realm} /></main>
}
