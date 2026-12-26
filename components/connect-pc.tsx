'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Monitor } from 'lucide-react'
import { PhoneSetupGuide } from '@/components/phone-setup-guide'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { linkConfirmation, type ConnectorLink } from '@/connector/protocol/connector-link'

/** Where the app sends a new user: approve this PC once, then get the phone ready right away. */
export function ConnectPc({ link }: { link: ConnectorLink | null }) {
  const router = useRouter()
  const [linked, setLinked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (!link) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Buka dari aplikasi di PC</CardTitle>
          <CardDescription>
            Link ini tidak lengkap. Buka Affiliate Phone Connector di PC, lalu pilih Hubungkan ke website.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const approve = async () => {
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/internal-inventory/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'link', ...link }),
      })
      const payload = (await response.json().catch(() => null)) as { linked?: boolean; error?: string } | null
      if (!response.ok || !payload?.linked) {
        setError(payload?.error ?? 'PC belum bisa dihubungkan. Coba lagi.')
        return
      }
      setLinked(true)
    } catch {
      setError('PC belum bisa dihubungkan. Periksa koneksi internet, lalu coba lagi.')
    } finally {
      setSaving(false)
    }
  }

  if (linked) {
    return (
      <Card className="w-full max-w-xl">
        <CardHeader>
          <CardTitle>Siapkan HP pertama</CardTitle>
          <CardDescription>Ikuti satu per satu. Setiap langkah dicek sendiri dan lanjut otomatis.</CardDescription>
        </CardHeader>
        <CardContent>
          <PhoneSetupGuide computerId={link.bridgeId} onFinish={() => router.push('/accounts?tab=devices')} />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="items-center text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
          <Monitor className="size-7" aria-hidden="true" />
        </span>
        <CardTitle className="text-xl">Hubungkan PC ini?</CardTitle>
        <CardDescription className="break-words">{link.name}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 text-center">
        <div className="flex flex-col gap-1 rounded-2xl bg-muted/60 px-4 py-4">
          <span className="text-sm text-muted-foreground">Cocokkan dengan angka di aplikasi</span>
          <span className="font-mono text-3xl font-semibold tracking-widest">{linkConfirmation(link.proof)}</span>
        </div>
        {error && <FieldError className="text-center">{error}</FieldError>}
        <Button size="lg" disabled={saving} onClick={() => void approve()}>
          {saving ? 'Menghubungkan…' : 'Hubungkan PC ini'}
        </Button>
        <p className="text-xs leading-5 text-muted-foreground">
          Angkanya beda, atau Anda tidak sedang memasang aplikasi? Tutup halaman ini. Aplikasi akan mengunduh alat USB
          Android dari Google;{' '}
          <a
            href="https://developer.android.com/studio/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            ketentuannya
          </a>{' '}
          berlaku saat Anda menghubungkan.
        </p>
      </CardContent>
    </Card>
  )
}
