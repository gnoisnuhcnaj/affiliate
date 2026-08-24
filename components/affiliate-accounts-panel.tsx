'use client'

import { useCallback, useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { AffiliateAccountCard, type AffiliateAccountCardData } from './affiliate-account-card'
import { NewAffiliateAccountDialog } from './new-affiliate-account-dialog'

/** Client-side panel because the tab must refetch after add/pause/delete without a full page reload. */
export function AffiliateAccountsPanel() {
  const [accounts, setAccounts] = useState<AffiliateAccountCardData[] | null>(null)
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/affiliate-accounts')
      const data = await res.json()
      setAccounts(data.accounts as AffiliateAccountCardData[])
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Pemilik link affiliate per program — komisi cair ke akun ini.
        </p>
        <NewAffiliateAccountDialog onChanged={() => void load()} />
      </div>
      {error && <p className="text-sm text-destructive">Gagal memuat daftar akun affiliate.</p>}
      {!error && accounts === null && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      )}
      {accounts !== null && accounts.length === 0 && (
        <p className="text-sm text-muted-foreground">Belum ada akun affiliate. Tambahkan pemilik link Shopee/TikTok.</p>
      )}
      {accounts !== null && accounts.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {accounts.map((a) => (
            <AffiliateAccountCard key={a.id} account={a} onChanged={() => void load()} />
          ))}
        </div>
      )}
    </div>
  )
}
