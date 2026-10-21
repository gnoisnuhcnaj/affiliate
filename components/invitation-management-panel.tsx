'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export type InvitationRealm = 'staff' | 'creator'

interface InvitationRecord {
  id: string
  realm: InvitationRealm
  state: string
  expiresAt: string
  createdAt: string
}

const INVITATION_STATES: Record<string, string> = {
  open: 'Menunggu pendaftaran',
  pending: 'Menunggu pendaftaran',
  ready: 'Menunggu pendaftaran',
  claimed: 'Pendaftaran dimulai',
  uncertain: 'Proses perlu diperiksa',
  completed: 'Selesai',
  revoked: 'Dicabut',
  expired: 'Kedaluwarsa',
}

interface InvitationLink {
  id: string
  url: string
  expiresAt: string
}

const GENERIC_ERROR = 'Undangan belum dapat dikelola. Coba lagi nanti.'

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia'
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

/** Management UI only appears when the server explicitly reports readiness. */
export function InvitationManagementPanel({
  realm,
  enabled,
  canManage,
  unavailableMessage = 'Undangan belum tersedia. Konfigurasi Supabase Auth belum siap di lingkungan ini.',
}: {
  realm: InvitationRealm
  enabled: boolean
  canManage: boolean
  unavailableMessage?: string
}) {
  const [invitations, setInvitations] = useState<InvitationRecord[] | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [link, setLink] = useState<InvitationLink | null>(null)
  const [copied, setCopied] = useState(false)
  const [revoking, setRevoking] = useState<InvitationRecord | null>(null)
  const [revokePending, setRevokePending] = useState(false)

  const load = useCallback(async () => {
    if (!enabled || !canManage) return
    setLoading(true)
    try {
      const response = await fetch('/api/team/invitations', { cache: 'no-store' })
      if (!response.ok) {
        setUnavailable(true)
        setInvitations(null)
        return
      }
      const data = await response.json() as { invitations?: InvitationRecord[] }
      setInvitations(Array.isArray(data.invitations) ? data.invitations.filter((item) => item.realm === realm) : [])
      setUnavailable(false)
    } catch {
      setUnavailable(true)
      setInvitations(null)
    } finally {
      setLoading(false)
    }
  }, [canManage, enabled, realm])

  useEffect(() => { queueMicrotask(() => { void load() }) }, [load])

  const createInvitation = async () => {
    if (creating) return
    if (!enabled) { toast.error(unavailableMessage); return }
    if (!canManage) { toast.error('Pembuatan undangan memerlukan pengelola perusahaan yang berwenang.'); return }
    setCreating(true)
    try {
      const response = await fetch('/api/team/invitations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ realm }),
      })
      const data = await response.json().catch(() => null) as InvitationLink | null
      if (!response.ok || !data || typeof data.id !== 'string' || typeof data.url !== 'string' || typeof data.expiresAt !== 'string') {
        toast.error(GENERIC_ERROR)
        if (response.status === 503 || response.status === 404) setUnavailable(true)
        return
      }
      const url = new URL(data.url, window.location.origin)
      if (url.origin !== window.location.origin || url.pathname !== '/join' || !url.hash) {
        toast.error(GENERIC_ERROR)
        return
      }
      setLink({ ...data, url: url.toString() })
      setCopied(false)
      await load()
    } catch {
      toast.error(GENERIC_ERROR)
    } finally {
      setCreating(false)
    }
  }

  const copyLink = async () => {
    if (!link || copied) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
      toast.success('Link undangan disalin. Simpan dan bagikan secara privat.')
    } catch {
      toast.error('Link tidak dapat disalin di browser ini.')
    }
  }

  const revoke = async () => {
    if (!revoking || revokePending) return
    setRevokePending(true)
    try {
      const response = await fetch(`/api/team/invitations/${encodeURIComponent(revoking.id)}`, { method: 'DELETE' })
      if (!response.ok) {
        toast.error(GENERIC_ERROR)
        return
      }
      setRevoking(null)
      toast.success('Undangan dicabut')
      await load()
    } catch {
      toast.error(GENERIC_ERROR)
    } finally {
      setRevokePending(false)
    }
  }

  return (
    <section aria-label={realm === 'staff' ? 'Undangan Staff' : 'Undangan Creator'} className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button type="button" onClick={() => void createInvitation()} disabled={creating}>
          {creating ? 'Membuat…' : '+ New'}
        </Button>
      </div>
      {unavailable && <p role="status" className="text-sm text-muted-foreground">Pengelolaan undangan belum tersedia. Tidak ada undangan yang dapat dibuat atau ditampilkan.</p>}
      {loading && <p className="text-sm text-muted-foreground">Memuat undangan…</p>}
      {!unavailable && invitations && invitations.length > 0 && <ul className="flex flex-col divide-y">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex flex-col gap-1">
              <span className="font-medium">{INVITATION_STATES[invitation.state] ?? 'Status undangan'}</span>
              <span className="text-xs text-muted-foreground">Dibuat {formatDate(invitation.createdAt)} · Kedaluwarsa {formatDate(invitation.expiresAt)}</span>
            </div>
            {!['completed', 'revoked', 'expired'].includes(invitation.state) && <Button type="button" size="sm" variant="outline" onClick={() => setRevoking(invitation)}>Cabut</Button>}
          </li>
        ))}
      </ul>}
      <Dialog open={link !== null} onOpenChange={(open) => { if (!open) { setLink(null); setCopied(false) } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link undangan dibuat</DialogTitle>
            <DialogDescription>Bagikan secara privat dalam 24 jam. Link ini tidak dapat dimuat kembali setelah dialog ditutup.</DialogDescription>
          </DialogHeader>
          {link && <Field>
            <FieldLabel htmlFor="invitation-link">Link privat</FieldLabel>
            <Input id="invitation-link" value={link.url} readOnly aria-readonly="true" autoComplete="off" />
            <p className="text-xs text-muted-foreground">Kedaluwarsa {formatDate(link.expiresAt)}</p>
          </Field>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => { setLink(null); setCopied(false) }}>Tutup</Button>
            <Button type="button" onClick={() => void copyLink()} disabled={!link || copied}>{copied ? 'Tersalin' : 'Salin link undangan'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={revoking !== null} onOpenChange={(open) => { if (!open && !revokePending) setRevoking(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut undangan?</AlertDialogTitle>
            <AlertDialogDescription>Link ini tidak dapat digunakan lagi setelah dicabut.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokePending}>Batal</AlertDialogCancel>
            <AlertDialogAction disabled={revokePending} onClick={() => void revoke()}>{revokePending ? 'Mencabut…' : 'Cabut undangan'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
