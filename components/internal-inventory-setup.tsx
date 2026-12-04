'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Info } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/reui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

type Status = 'loading' | 'not_ready' | 'ready' | 'active' | 'conflict' | 'error'

const endpoint = '/api/internal-inventory/setup'

export function InternalInventorySetup({ onActivated }: { onActivated: () => Promise<void> }) {
  const [status, setStatus] = useState<Status>('loading')
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const response = await fetch(endpoint, { cache: 'no-store' })
      const data: { status?: string } = await response.json()
      if (!response.ok || !['not_ready', 'ready', 'active', 'conflict'].includes(data.status ?? '')) {
        throw new Error()
      }
      setStatus(data.status as Status)
    } catch {
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function activate() {
    setAttempted(true)
    if (!name.trim() || name.trim().length > 100 || saving) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      const data: { status?: string } = await response.json()
      if (!response.ok || data.status !== 'active') throw new Error()
      setStatus('active')
      await onActivated()
    } catch {
      setError('Aktivasi belum terkonfirmasi. Periksa status sebelum mencoba kembali.')
    } finally {
      setSaving(false)
    }
  }

  if (status === 'active') return null

  const invalid = attempted && (!name.trim() || name.trim().length > 100)

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Aktivasi koneksi perangkat</CardTitle>
        <CardDescription>
          Siapkan workspace perusahaan agar PC Windows dan HP Android dapat dihubungkan.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        {status === 'loading' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-3.5" aria-hidden="true" />
            <span>Memeriksa kesiapan layanan…</span>
          </div>
        )}

        {status === 'not_ready' && (
          <Alert variant="info">
            <Info aria-hidden="true" />
            <AlertDescription>
              Layanan server belum disiapkan. Hubungi pengelola sistem untuk melengkapi konfigurasi workspace.
            </AlertDescription>
          </Alert>
        )}

        {status === 'conflict' && (
          <Alert variant="warning">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>
              Registrasi workspace tidak cocok. Hubungi pengelola untuk memeriksa pengaturan.
            </AlertDescription>
          </Alert>
        )}

        {status === 'error' && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>
              Kesiapan aktivasi belum dapat diperiksa. Pastikan sesi Founder masih aktif.
            </AlertDescription>
          </Alert>
        )}

        {status === 'ready' && (
          <form
            noValidate
            onSubmit={event => {
              event.preventDefault()
              void activate()
            }}
          >
            <FieldGroup className="gap-4">
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="inventory-workspace-name">Nama workspace perusahaan</FieldLabel>
                <Input
                  id="inventory-workspace-name"
                  value={name}
                  onChange={event => setName(event.target.value)}
                  disabled={saving}
                  aria-invalid={invalid || undefined}
                  placeholder="Contoh: Livou Studio"
                />
                {invalid && <FieldError>Isi nama workspace, maksimal 100 karakter.</FieldError>}
              </Field>

              {error && <FieldError>{error}</FieldError>}

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={saving}>
                  {saving ? 'Mengaktifkan…' : 'Aktifkan koneksi perangkat'}
                </Button>
                <Button type="button" variant="outline" disabled={saving} onClick={() => void load()}>
                  Periksa kesiapan aktivasi
                </Button>
              </div>
            </FieldGroup>
          </form>
        )}

        {status !== 'ready' && status !== 'loading' && (
          <div>
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void load()}>
              Periksa kesiapan aktivasi
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
