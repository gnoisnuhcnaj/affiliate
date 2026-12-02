'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel, FieldDescription, FieldError, FieldGroup } from '@/components/ui/field'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from '@/components/ui/alert-dialog'

import { useCurrentUser } from '@/hooks/use-current-user'
import { InternalInventorySetup } from './internal-inventory-setup'

type Connection = { id: string; name: string; paired: boolean; pairingExpiresAt: string | null; lastSeenAt: string | null; revokedAt: string | null; devices: { id: string; name: string; state: string; lastSeenAt: string | null }[] }
type Pairing = { pairing: { origin: string; bridgeId: string; code: string }; expiresAt: string }
const endpoint = '/api/internal-inventory/connections'
const recent = (value: string | null, now: number) => !!value && now - Date.parse(value) >= 0 && now - Date.parse(value) < 30_000
const timestamp = (value: string | null) => value ? new Date(value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB' : 'Belum ada'

/** Browser management for the server-configured internal workspace, never the legacy control panel. */
export function InternalInventoryConnections() {
  const { user } = useCurrentUser()
  const [connections, setConnections] = useState<Connection[]>([])
  const [installerVersion, setInstallerVersion] = useState<string | null>(null)
  const [now, setNow] = useState(0)
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revoking, setRevoking] = useState<Connection | null>(null)
  const load = useCallback(async () => {
    try {
      const response = await fetch(endpoint, { cache: 'no-store' })
      if (!response.ok) {
        setConnections([]); setPairing(null); setRevoking(null)
        setError(response.status === 503 ? 'Koneksi perangkat belum tersedia untuk workspace ini. Hubungi pengelola sistem untuk memeriksa konfigurasi.' : response.status === 403 ? 'Status koneksi belum dapat dimuat. Anda tidak memiliki izin Kelola koneksi perangkat.' : 'Status koneksi belum dapat dimuat. Periksa sesi dan coba lagi.')
        return
      }
      const data = await response.json() as { connections: Connection[]; installerVersion?: string }
      if (!Array.isArray(data.connections)) throw new Error()
      setInstallerVersion(data.installerVersion ?? null)
      setConnections(data.connections); setNow(Date.now()); setError('')
    } catch { setError('Status koneksi belum dapat dimuat. Diperlukan izin Kelola Accounts dan konfigurasi internal yang siap.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    const refresh = () => { setNow(Date.now()); void load() }
    const initial = setTimeout(refresh, 0)
    const timer = setInterval(refresh, 15_000)
    return () => { clearTimeout(initial); clearInterval(timer) }
  }, [load])
  const create = async () => {
    setAttempted(true)
    if (!name.trim() || name.trim().length > 100) return
    setBusy(true); setError('')
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', name: name.trim() }) })
      if (!response.ok) throw new Error()
      setPairing(await response.json() as Pairing); setName(''); setAttempted(false)
      await load()
    } catch { setError('Pairing belum dapat dibuat. Jangan ulangi otomatis jika hasil sebelumnya belum pasti; refresh status terlebih dahulu.') }
    finally { setBusy(false) }
  }
  const revoke = async () => {
    if (!revoking) return
    setBusy(true); setError('')
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'revoke', bridgeId: revoking.id }) })
      if (!response.ok) throw new Error()
      if (pairing?.pairing.bridgeId === revoking.id) setPairing(null)
      setRevoking(null); await load()
    } catch { setError('Pencabutan belum terkonfirmasi. Refresh status sebelum mencoba kembali.') }
    finally { setBusy(false) }
  }
  const download = () => {
    if (!pairing || Date.parse(pairing.expiresAt) <= Date.now()) { setError('Kode pairing kedaluwarsa. Buat koneksi baru.'); return }
    const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(pairing.pairing)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = objectUrl; link.download = 'internal-inventory-pairing.json'; link.click()
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
  const invalidName = attempted && (!name.trim() || name.trim().length > 100)
  return <Card>
    <CardHeader><CardTitle>Koneksi Windows internal</CardTitle><CardDescription>Hanya identitas dan status Android yang dipilih. Tidak membaca layar, mengendalikan HP, atau mengirim posting.</CardDescription></CardHeader>
    <CardContent className="flex min-w-0 flex-col gap-4">
      {!loading && !error && <Field><FieldLabel>1. Pasang connector di PC Windows</FieldLabel><FieldDescription>{installerVersion ? `Windows 64-bit · versi ${installerVersion}. Unduh dan instal sekali di komputer yang akan disambungkan.` : 'Installer Windows belum tersedia. Jika connector sudah terpasang, lanjutkan ke pairing.'}</FieldDescription>{installerVersion && <Button variant="outline" asChild><a href={`${endpoint}?download=windows`}>Unduh Affiliate Phone Connector untuk Windows (.exe)</a></Button>}</Field>}
      {!loading && !error && <FieldGroup><FieldDescription>2. Buat pairing untuk komputer ini. Jika sudah terhubung, tidak perlu pairing ulang.</FieldDescription><Field data-invalid={invalidName || undefined}><FieldLabel htmlFor="inventory-connection-name">Nama komputer</FieldLabel><Input id="inventory-connection-name" value={name} onChange={event => setName(event.target.value)} aria-invalid={invalidName || undefined} disabled={busy} />{invalidName && <FieldError>Isi nama komputer, maksimal 100 karakter.</FieldError>}</Field><Button type="button" disabled={busy} onClick={() => void create()}>Buat pairing Windows</Button></FieldGroup>}
      {!error && pairing && <Field><FieldLabel>Berkas pairing sekali pakai</FieldLabel><FieldDescription>Berlaku sampai {timestamp(pairing.expiresAt)}. Buka Affiliate Phone Connector di Windows, ikuti panduan USB, lalu pilih berkas pairing ini. Berkas ini rahasia; hapus manual setelah digunakan. Kode tidak dapat ditampilkan ulang setelah halaman ditutup.</FieldDescription><Button type="button" variant="outline" disabled={busy} onClick={download}>Unduh pairing internal</Button></Field>}
      {error && <FieldError>{error}</FieldError>}
      {error && user?.accountLevel === 'founder' && <InternalInventorySetup onActivated={load} />}
      <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>Refresh status koneksi</Button>
      {loading && <FieldDescription>Memuat koneksi…</FieldDescription>}
      {!loading && !error && connections.length === 0 && <FieldDescription>Belum ada komputer yang dipasangkan.</FieldDescription>}
      {!error && connections.map(connection => <Field key={connection.id}>
        <FieldLabel>{connection.name}</FieldLabel>
        <Badge variant="secondary">{connection.revokedAt ? 'Akses dicabut' : connection.paired ? recent(connection.lastSeenAt, now) ? 'Heartbeat terbaru' : 'Heartbeat tidak terbaru' : connection.pairingExpiresAt && Date.parse(connection.pairingExpiresAt) > now ? 'Menunggu pairing' : 'Pairing kedaluwarsa'}</Badge>
        <FieldDescription>Heartbeat terakhir: {timestamp(connection.lastSeenAt)}. Heartbeat bukan bukti HP siap atau izin agent.</FieldDescription>
        {connection.devices.map(device => <FieldDescription key={device.id}>{device.name} · {!connection.revokedAt && recent(device.lastSeenAt, now) && device.state === 'device' ? 'online · laporan terbaru' : 'offline / laporan tidak terbaru'} · {timestamp(device.lastSeenAt)}</FieldDescription>)}
        {!connection.revokedAt && <Button type="button" variant="outline" disabled={busy} onClick={() => setRevoking(connection)}>Cabut koneksi {connection.name}</Button>}
      </Field>)}
      <AlertDialog open={!!revoking} onOpenChange={open => { if (!busy && !open) setRevoking(null) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Cabut koneksi Windows?</AlertDialogTitle><AlertDialogDescription>Credential dan kode pairing {revoking?.name} tidak berlaku lagi. Perangkat koneksi ini tidak dapat dibaca agent. Hentikan pada tray hanya menghentikan pelaporan lokal, bukan mencabut credential.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel><Button type="button" variant="destructive" disabled={busy} onClick={() => void revoke()}>Ya, cabut koneksi</Button></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </CardContent>
  </Card>
}
