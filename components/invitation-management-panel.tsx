'use client'

import { useRef, useState } from 'react'
import { copyInvitationLink } from '@/lib/copy-invitation-link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { NewActionButton } from '@/components/new-action-button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

export type InvitationRealm = 'staff' | 'creator'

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
  const [creating, setCreating] = useState(false)
  const [link, setLink] = useState<InvitationLink | null>(null)
  const [copied, setCopied] = useState(false)
  const linkInput = useRef<HTMLInputElement>(null)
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
        return
      }
      const url = new URL(data.url, window.location.origin)
      if (url.origin !== window.location.origin || url.pathname !== '/join' || !url.hash) {
        toast.error(GENERIC_ERROR)
        return
      }
      setLink({ ...data, url: url.toString() })
      setCopied(false)
    } catch {
      toast.error(GENERIC_ERROR)
    } finally {
      setCreating(false)
    }
  }

  const copyLink = async () => {
    if (!link || copied) return
    try {
      const success = await copyInvitationLink(link.url, {
        writeText: navigator.clipboard?.writeText ? (text) => navigator.clipboard.writeText(text) : undefined,
        select: () => { linkInput.current?.focus(); linkInput.current?.select(); linkInput.current?.setSelectionRange(0, link.url.length) },
        copySelected: () => document.execCommand('copy'),
      })
      if (!success) { toast.error('Salin otomatis diblokir browser. Link sudah dipilih; gunakan Salin atau Ctrl/Cmd+C.'); return }
      setCopied(true)
      toast.success('Link undangan disalin. Simpan dan bagikan secara privat.')
    } catch {
      toast.error('Link tidak dapat disalin di browser ini.')
    }
  }

  return (
    <section aria-label={realm === 'staff' ? 'Undangan Staff' : 'Undangan Creator'} className="flex flex-col gap-3">
      <div className="flex justify-end">
        <NewActionButton type="button" onClick={() => void createInvitation()} disabled={creating}>
          {creating ? 'Membuat…' : '+ New'}
        </NewActionButton>
      </div>
      <Dialog open={link !== null} onOpenChange={(open) => { if (!open) { setLink(null); setCopied(false) } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link undangan dibuat</DialogTitle>
            <DialogDescription>Bagikan secara privat dalam 24 jam. Link ini tidak dapat dimuat kembali setelah dialog ditutup.</DialogDescription>
          </DialogHeader>
          {link && <FieldGroup><Field>
            <FieldLabel htmlFor="invitation-link">Link privat</FieldLabel>
            <Input ref={linkInput} id="invitation-link" value={link.url} readOnly aria-readonly="true" autoComplete="off" />
            <p className="text-xs text-muted-foreground">Kedaluwarsa {formatDate(link.expiresAt)}</p>
          </Field></FieldGroup>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => { setLink(null); setCopied(false) }}>Tutup</Button>
            <Button type="button" onClick={() => void copyLink()} disabled={!link || copied}>{copied ? 'Tersalin' : 'Salin link undangan'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </section>
  )
}
