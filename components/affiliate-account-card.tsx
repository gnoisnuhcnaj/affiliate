'use client'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AffiliateAccountActions } from './affiliate-account-actions'

const PLATFORM_LABELS: Record<string, string> = { shopee: 'Shopee', tiktok: 'TikTok' }

export interface AffiliateAccountCardData {
  id: string
  name: string
  platform: string
  status: string
  linkCount: number
}

export function AffiliateAccountCard({ account, onChanged }: { account: AffiliateAccountCardData; onChanged?: () => void }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{account.name}</CardTitle>
          <div className="flex items-center gap-1.5">
            <Badge variant="outline">{PLATFORM_LABELS[account.platform] ?? account.platform}</Badge>
            <Badge variant={account.status === 'active' ? 'default' : 'secondary'}>
              {account.status === 'active' ? 'Aktif' : 'Paused'}
            </Badge>
          </div>
        </div>
        <CardDescription>
          Memegang {account.linkCount} link afiliasi produk
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AffiliateAccountActions accountId={account.id} status={account.status} notes={null} onChanged={onChanged} />
      </CardContent>
    </Card>
  )
}
