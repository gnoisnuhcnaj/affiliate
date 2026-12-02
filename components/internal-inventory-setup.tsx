'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldDescription, FieldError } from '@/components/ui/field'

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
      if (!response.ok || !['not_ready', 'ready', 'active', 'conflict'].includes(data.status ?? '')) throw new Error()
      setStatus(data.status as Status)
    } catch { setStatus('error') }
  }, [])
  useEffect(() => { void load() }, [load])
  async function activate() {
    setAttempted(true)
    if (!name.trim() || name.trim().length > 100 || saving) return
    setSaving(true); setError('')
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name.trim() }) })
      const data: { status?: string } = await response.json()
      if (!response.ok || data.status !== 'active') throw new Error()
      setStatus('active')
      await onActivated()
    } catch { setError('Aktivasi belum terkonfirmasi. Periksa status sebelum mencoba kembali.') }
    finally { setSaving(false) }
  }
  if (status === 'active') return null
  const invalid = attempted && (!name.trim() || name.trim().length > 100)
  return <Field>
    <FieldLabel>Aktivasi koneksi perangkat</FieldLabel>
    {status === 'loading' && <FieldDescription>Memeriksa kesiapan layanan…</FieldDescription>}
    {status === 'not_ready' && <FieldDescription>Layanan server belum disiapkan. Pengelola sistem perlu menyiapkan koneksi database terbatas dan konfigurasi workspace sebelum aktivasi. HP tidak perlu dipasangkan ulang.</FieldDescription>}
    {status === 'conflict' && <FieldError>Registrasi workspace tidak cocok. Hubungi pengelola; tidak ada data yang ditimpa.</FieldError>}
    {status === 'error' && <FieldError>Kesiapan aktivasi belum dapat diperiksa. Pastikan sesi Founder masih aktif.</FieldError>}
    {status === 'ready' && <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor="inventory-workspace-name">Nama workspace perusahaan</FieldLabel>
      <Input id="inventory-workspace-name" value={name} onChange={event => setName(event.target.value)} disabled={saving} aria-invalid={invalid || undefined} />
      {invalid && <FieldError>Isi nama workspace, maksimal 100 karakter.</FieldError>}
      <FieldDescription>Aktivasi mendaftarkan workspace dan akses Founder untuk perusahaan ini. Tidak mengaktifkan kontrol HP.</FieldDescription>
      <Button onClick={() => void activate()} disabled={saving}>{saving ? 'Mengaktifkan…' : 'Aktifkan koneksi perangkat'}</Button>
    </Field>}
    {error && <FieldError>{error}</FieldError>}
    <Button variant="outline" disabled={saving} onClick={() => void load()}>Periksa kesiapan aktivasi</Button>
  </Field>
}
