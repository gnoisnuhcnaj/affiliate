'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'

const PLATFORM_LABELS: Record<string, string> = { shopee: 'Shopee', tiktok: 'TikTok' }

interface AffiliateLinkRow {
  platform: string
  link: string
  accountId: string
  accountName: string
}

interface AffiliateAccountOption {
  id: string
  name: string
  platform: string
}

/**
 * Per-platform affiliate links of one product. One active link per platform:
 * saving overwrites the existing row (no history), deleting falls back to the
 * product's direct catalog link.
 */
export function AffiliateLinkSection({ productId }: { productId: string }) {
  const router = useRouter()
  const [links, setLinks] = useState<AffiliateLinkRow[] | null>(null)
  const [accounts, setAccounts] = useState<AffiliateAccountOption[]>([])
  const [editingPlatform, setEditingPlatform] = useState<string | null>(null)
  const [linkDraft, setLinkDraft] = useState('')
  const [accountDraft, setAccountDraft] = useState<string | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingPlatform, setDeletingPlatform] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const [linksRes, accountsRes] = await Promise.all([
        fetch(`/api/products/${productId}/affiliate-links`),
        // Link owners live in the registry now (ADR-0009): active shopee/tiktok Akun.
        fetch('/api/accounts'),
      ])
      const linksData = await linksRes.json()
      const accountsData = await accountsRes.json()
      setLinks(linksData.links as AffiliateLinkRow[])
      setAccounts(
        ((accountsData.accounts ?? []) as Array<{ id: string; username: string; platform: string; archivedAt: string | null }>)
          .filter((a) => !a.archivedAt && (a.platform === 'shopee' || a.platform === 'tiktok'))
          .map((a) => ({ id: a.id, name: a.username, platform: a.platform })),
      )
    } catch {
      toast.error('Gagal memuat link afiliasi')
    }
  }, [productId])

  useEffect(() => {
    void reload()
  }, [reload])

  // Refresh the panel when the tab regains visibility after account changes elsewhere.
  useEffect(() => {
    const onFocus = () => void reload()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload])

  const startEdit = (platform: string) => {
    const existing = links?.find((l) => l.platform === platform)
    setEditingPlatform(platform)
    setLinkDraft(existing?.link ?? '')
    setAccountDraft(existing?.accountId ?? null)
    setAttempted(false)
  }

  const saveLink = async () => {
    if (!editingPlatform) return
    if (!linkDraft.trim() || !accountDraft) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/products/${productId}/affiliate-links`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform: editingPlatform, link: linkDraft.trim(), accountId: accountDraft }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan link afiliasi')
        return
      }
      toast.success(`Link afiliasi ${PLATFORM_LABELS[editingPlatform]} disimpan`)
      setEditingPlatform(null)
      await reload()
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan link afiliasi')
    } finally {
      setSaving(false)
    }
  }

  const deleteLink = async () => {
    if (!deletingPlatform) return
    setDeletingPlatform(null)
    try {
      const res = await fetch(`/api/products/${productId}/affiliate-links?platform=${deletingPlatform}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus link afiliasi')
        return
      }
      toast.success('Link afiliasi dihapus — produk kembali memakai link katalog langsung')
      await reload()
      router.refresh()
    } catch {
      toast.error('Gagal menghapus link afiliasi')
    }
  }

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} disalin!`)
    } catch {
      toast.error('Gagal menyalin')
    }
  }

  const renderPlatform = (platform: string) => {
    const label = PLATFORM_LABELS[platform]
    const row = links?.find((l) => l.platform === platform)

    if (editingPlatform === platform) {
      const eligible = accounts.filter((a) => a.platform === platform)
      return (
        <Field key={platform} data-invalid={undefined}>
          <FieldLabel>Link afiliasi {label}</FieldLabel>
          <div className="flex flex-col gap-2">
            <Input
              value={linkDraft}
              onChange={(e) => setLinkDraft(e.target.value)}
              placeholder={`https://${platform}.example/...`}
              aria-invalid={(attempted && !linkDraft.trim()) || undefined}
            />
            <Select value={accountDraft ?? undefined} onValueChange={setAccountDraft}>
              <SelectTrigger className="w-full" aria-invalid={(attempted && !accountDraft) || undefined}>
                <SelectValue placeholder="Pilih akun affiliate" />
              </SelectTrigger>
              <SelectContent>
                {eligible.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {eligible.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada akun affiliate {label}. Tambahkan dulu di halaman Akun → tab Akun Affiliate.
              </p>
            )}
            {attempted && (!linkDraft.trim() || !accountDraft) && (
              <p className="text-sm text-destructive">Isi link dan pilih akun affiliate.</p>
            )}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void saveLink()} disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditingPlatform(null)} disabled={saving}>
                Batal
              </Button>
            </div>
          </div>
        </Field>
      )
    }

    if (!row) {
      return (
        <Field key={platform}>
          <FieldLabel>Link afiliasi {label}</FieldLabel>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Belum ada — komentar memakai link produk langsung</span>
            <Button size="sm" variant="outline" onClick={() => startEdit(platform)}>
              + Tambah
            </Button>
          </div>
        </Field>
      )
    }

    return (
      <Field key={platform}>
        <FieldLabel>
          Link afiliasi {label}{' '}
          <Badge variant="secondary" className="ml-1 align-middle">
            {row.accountName}
          </Badge>
        </FieldLabel>
        <div className="flex items-center justify-between gap-2">
          <a
            href={row.link}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 truncate rounded-md border border-transparent bg-muted/40 p-2 text-xs transition-colors hover:border-border hover:bg-muted/60"
          >
            {row.link}
          </a>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => void copyToClipboard(row.link, `Link afiliasi ${label}`)}>
              Salin
            </Button>
            <Button size="sm" variant="ghost" onClick={() => startEdit(platform)}>
              Ganti
            </Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeletingPlatform(platform)}>
              Hapus
            </Button>
          </div>
        </div>
      </Field>
    )
  }

  if (links === null) {
    return (
      <FieldGroup>
        <Separator />
        <div className="h-16 animate-pulse rounded-md bg-muted" />
      </FieldGroup>
    )
  }

  return (
    <FieldGroup>
      <Separator />
      {renderPlatform('shopee')}
      {renderPlatform('tiktok')}
      <AlertDialog open={!!deletingPlatform} onOpenChange={(open) => !open && setDeletingPlatform(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus link afiliasi?</AlertDialogTitle>
            <AlertDialogDescription>
              Komentar untuk produk ini akan memakai link katalog langsung{deletingPlatform ? ` ${PLATFORM_LABELS[deletingPlatform]}` : ''} tanpa tracking afiliasi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void deleteLink()}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FieldGroup>
  )
}
