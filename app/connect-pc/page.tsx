import type { Metadata } from 'next'
import { ConnectPc } from '@/components/connect-pc'
import { readConnectPcParams } from '@/connector/protocol/connector-link'
import { requirePageAccessMember } from '@/lib/page-access'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Hubungkan PC — Affiliate LivouGroup',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

/** Outside the dashboard shell on purpose: a first-time user should see one thing to do. */
export default async function ConnectPcPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requirePageAccessMember('/accounts')
  return (
    <main className="flex min-h-svh items-center justify-center p-4 md:p-6">
      <ConnectPc link={readConnectPcParams(await searchParams)} />
    </main>
  )
}
