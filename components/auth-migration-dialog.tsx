'use client'

import { useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import { useRouter } from 'next/navigation'
import { clearCurrentUserCache } from '@/hooks/use-current-user'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/reui/badge'

type Status = { realm: string; staffId: string | null; creatorProfileId: string | null; state: string; active: boolean }
type AuthStatus = { enabled: boolean; canManage: boolean; bootstrapAvailable?: boolean; currentStaffId?: string; identities: Status[] }

/** Explicit per-person operation, separate from ordinary profile saves. */
export function AuthMigrationDialog({ realm, principalId, name }: { realm: 'staff' | 'creator'; principalId: string; name: string }) {
  const id = useId()
  const router = useRouter()
  const [enabled, setEnabled] = useState(false)
  const [canManage, setCanManage] = useState(false)
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false)
  const [bootstrapToken, setBootstrapToken] = useState('')
  const [currentStaffId, setCurrentStaffId] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    const response = await fetch('/api/team/auth', { cache: 'no-store' })
    if (!response.ok) return
    const data = await response.json() as AuthStatus
    setEnabled(data.enabled)
    setCanManage(data.canManage)
    setBootstrapAvailable(data.bootstrapAvailable === true)
    setCurrentStaffId(data.currentStaffId ?? '')
    setStatus(data.identities.find(item => item.realm === realm && (realm === 'staff' ? item.staffId : item.creatorProfileId) === principalId) ?? null)
  }
  // Fetch only while the dialog is open, not once per row on every render.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    void fetch('/api/team/auth', { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Konfigurasi Auth tidak tersedia')
      const data = await response.json() as AuthStatus
      if (cancelled) return
      setEnabled(data.enabled); setCanManage(data.canManage)
      setBootstrapAvailable(data.bootstrapAvailable === true); setCurrentStaffId(data.currentStaffId ?? '')
      setStatus(data.identities.find(item => item.realm === realm && (realm === 'staff' ? item.staffId : item.creatorProfileId) === principalId) ?? null)
    }).catch(() => { if (!cancelled) toast.error('Status Auth gagal dimuat') })
    return () => { cancelled = true }
  }, [open, principalId, realm])

  const bootstrap = bootstrapAvailable && realm === 'staff' && principalId === currentStaffId && !status
  const reset = status?.state === 'provisioned'
  const selfReset = reset && realm === 'staff' && principalId === currentStaffId
  const canAct = enabled && (canManage || bootstrap) && (!status || reset) && !selfReset
  const badEmail = !reset && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const badPassword = password.length < 12 || password.length > 256
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setAttempted(true)
    if (saving || !canAct || badEmail || badPassword || (!reset && !confirmed) || (bootstrap && !bootstrapToken.trim())) return
    setSaving(true)
    try {
      const response = await fetch(bootstrap ? '/api/team/auth/bootstrap' : '/api/team/auth', {
        method: 'POST', headers: { 'content-type': 'application/json', ...(bootstrap ? { 'x-auth-bootstrap-token': bootstrapToken.trim() } : {}) },
        body: JSON.stringify(bootstrap
          ? { email: email.trim(), password, emailOwnershipConfirmed: confirmed }
          : { action: reset ? 'reset' : 'provision', realm, principalId, password,
              ...(!reset ? { email: email.trim(), emailOwnershipConfirmed: confirmed } : {}) }) })
      const data = await response.json().catch(() => null) as { state?: string; error?: string } | null
      if (!response.ok) throw new Error(data?.error ?? 'Operasi gagal')
      setPassword(''); setBootstrapToken('')
      if (bootstrap) {
        toast[data?.state === 'uncertain' ? 'warning' : 'success'](data?.state === 'uncertain'
          ? 'Setup belum pasti. Jangan ulangi create; diperlukan rekonsiliasi operator.'
          : 'Pengelola pertama terdaftar. Masuk ulang dengan password baru, lalu verifikasi autentikator.')
        clearCurrentUserCache()
        router.replace('/login')
        return
      }
      await load()
      if (data?.state === 'uncertain') toast.warning('Hasil belum pasti. Jangan ulangi provisioning; diperlukan rekonsiliasi operator.')
      else { toast.success(reset ? 'Password Auth diubah; sesi lama dicabut' : 'Identitas Auth dibuat. Login berikutnya memakai Supabase.'); setOpen(false) }
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Operasi gagal'); await load().catch(() => {}) }
    finally { setSaving(false) }
  }

  return <>
    <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>Login Auth</Button>
    <Dialog open={open} onOpenChange={next => { if (saving) return; setOpen(next); if (!next) { setPassword(''); setBootstrapToken(''); setEmail(''); setConfirmed(false); setAttempted(false) } }}>
      <DialogContent><DialogHeader><DialogTitle>Login Auth — {name}</DialogTitle>
        <DialogDescription>Migrasi per orang, bukan perubahan profil biasa. Login tetap memakai username. Password lama tidak digunakan lagi setelah migrasi dimulai.</DialogDescription></DialogHeader>
        <form onSubmit={submit} noValidate><FieldGroup>
          <Badge variant={status?.state === 'provisioned' ? 'success-light' : 'outline'}>{status?.state ?? 'Belum dimigrasikan'}</Badge>
          {!enabled && <FieldDescription>Supabase Auth belum diaktifkan pada aplikasi. Login existing tetap berlaku.</FieldDescription>}
          {enabled && !canManage && !bootstrap && <FieldDescription>Hanya pengelola perusahaan yang juga admin aplikasi dapat memprovision/reset identitas. Bootstrap owner dilakukan operator melalui prosedur release.</FieldDescription>}
          {status && !reset && <FieldDescription>Operasi sebelumnya belum selesai. Jangan membuat ulang atau mengadopsi akun berdasarkan email. Hubungi operator untuk rekonsiliasi.</FieldDescription>}
          {selfReset && <FieldDescription>Reset login pengelola yang sedang digunakan memerlukan pengelola lain atau prosedur pemulihan operator; tidak dijalankan dari sesi ini.</FieldDescription>}
          {canAct && <>
            {bootstrap && <Field data-invalid={attempted && !bootstrapToken.trim()}>
              <FieldLabel htmlFor={`${id}-bootstrap`}>Token setup pengelola pertama</FieldLabel>
              <Input id={`${id}-bootstrap`} type="password" autoComplete="off" value={bootstrapToken} onChange={event => setBootstrapToken(event.target.value)} aria-invalid={attempted && !bootstrapToken.trim()} />
              <FieldDescription>Token operator dari environment Openship, bukan anon key atau service-role key. Hanya menyiapkan identitas admin yang sedang login.</FieldDescription>
              {attempted && !bootstrapToken.trim() && <FieldError>Token setup wajib diisi.</FieldError>}
            </Field>}
            {!reset && <>
              <Field data-invalid={attempted && badEmail}><FieldLabel htmlFor={`${id}-email`}>Email nyata</FieldLabel>
                <Input id={`${id}-email`} type="email" autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} aria-invalid={attempted && badEmail} />
                {attempted && badEmail && <FieldError>Email valid wajib diisi.</FieldError>}
              </Field>
              <Field orientation="horizontal" data-invalid={attempted && !confirmed}>
                <Checkbox id={`${id}-confirmed`} checked={confirmed} onCheckedChange={value => setConfirmed(value === true)} aria-invalid={attempted && !confirmed} />
                <FieldLabel htmlFor={`${id}-confirmed`}>Saya sudah memverifikasi alamat ini benar-benar dikuasai orang tersebut.</FieldLabel>
              </Field>
              {attempted && !confirmed && <FieldError>Konfirmasi kepemilikan email diperlukan; bukan sekadar format email valid.</FieldError>}
            </>}
            <Field data-invalid={attempted && badPassword}><FieldLabel htmlFor={`${id}-password`}>Password baru</FieldLabel>
              <Input id={`${id}-password`} type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-invalid={attempted && badPassword} />
              <FieldDescription>Minimal 12 karakter. Sampaikan melalui jalur aman, bukan email otomatis. Admin wajib verifikasi autentikator saat login.</FieldDescription>
              {attempted && badPassword && <FieldError>Password harus 12–256 karakter.</FieldError>}
            </Field>
          </>}
          <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => { setOpen(false); setPassword(''); setBootstrapToken(''); setEmail(''); setConfirmed(false) }}>Tutup</Button>
            {canAct && <Button type="submit" disabled={saving}>{saving ? 'Memproses…' : bootstrap ? 'Siapkan pengelola pertama' : reset ? 'Reset password Auth' : 'Migrasikan login orang ini'}</Button>}
          </DialogFooter>
        </FieldGroup></form>
      </DialogContent>
    </Dialog>
  </>
}
