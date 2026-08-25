'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { CalendarDays, ExternalLink, Plus, Copy, Pencil, Trash2 } from 'lucide-react'
import type { DateRange } from 'react-day-picker'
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
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { NewUnggahanDialog, type AccountOption, type ContentOption, type UnggahanData } from './new-unggahan-dialog'
import { PLATFORM_LABELS } from './social-account-dialog'

const PLATFORM_KEYS = Object.keys(PLATFORM_LABELS)

const TYPE_LABELS: Record<string, string> = {
  single_photo: 'Single',
  carousel: 'Carousel',
  reel: 'Reel',
}

function formatDay(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T00:00:00`)
  return Number.isNaN(day.getTime()) ? iso : format(day, 'd MMM yyyy', { locale: localeId })
}

/** Client-side panel so the table refetches after add/edit/delete without a page reload. */
export function UnggahanPanel() {
  const [rows, setRows] = useState<UnggahanData[] | null>(null)
  const [contents, setContents] = useState<ContentOption[]>([])
  const [accounts, setAccounts] = useState<AccountOption[]>([])
  const [error, setError] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<UnggahanData | null>(null)
  const [pendingDelete, setPendingDelete] = useState<UnggahanData | null>(null)

  // Filters
  const [platformFilter, setPlatformFilter] = useState('all')
  const [range, setRange] = useState<DateRange | undefined>(undefined)

  const load = useCallback(async () => {
    try {
      const [uRes, cRes, aRes] = await Promise.all([
        fetch('/api/unggahan'),
        fetch('/api/contents'),
        fetch('/api/social-accounts'),
      ])
      const uData = await uRes.json()
      const cData = await cRes.json()
      const aData = await aRes.json()
      setRows((uData.unggahan ?? []) as UnggahanData[])
      setContents(
        ((cData.contents ?? []) as ContentOption[]).map((c) => ({ id: c.id, name: c.name, type: c.type })),
      )
      setAccounts((aData.accounts ?? []) as AccountOption[])
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    if (!rows) return []
    return rows.filter((r) => {
      if (platformFilter !== 'all' && r.platform !== platformFilter) return false
      if (range?.from) {
        const day = r.uploadedAt.slice(0, 10)
        const from = format(range.from, 'yyyy-MM-dd')
        const to = range.to ? format(range.to, 'yyyy-MM-dd') : from
        if (day < from || day > to) return false
      }
      return true
    })
  }, [rows, platformFilter, range])

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    try {
      const res = await fetch(`/api/unggahan/${target.id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Gagal menghapus unggahan')
        return
      }
      toast.success('Unggahan dihapus')
      void load()
    } catch {
      toast.error('Gagal menghapus unggahan')
    }
  }

  const copyLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Link disalin')
    } catch {
      toast.error('Gagal menyalin link')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={platformFilter} onValueChange={setPlatformFilter}>
            <SelectTrigger className="w-[170px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua platform</SelectItem>
              {PLATFORM_KEYS.map((key) => (
                <SelectItem key={key} value={key}>
                  {PLATFORM_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="justify-start font-normal">
                <CalendarDays />
                {range?.from && range?.to
                  ? `${format(range.from, 'd MMM', { locale: localeId })} – ${format(range.to, 'd MMM', { locale: localeId })}`
                  : 'Semua tanggal'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                locale={localeId}
                mode="range"
                selected={range}
                onSelect={setRange}
                numberOfMonths={2}
                autoFocus
              />
            </PopoverContent>
          </Popover>
          {(platformFilter !== 'all' || range?.from) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPlatformFilter('all')
                setRange(undefined)
              }}
            >
              Reset filter
            </Button>
          )}
          <span className="text-sm text-muted-foreground">
            {filtered.length} unggahan
          </span>
        </div>
        <Button
          onClick={() => {
            setEditing(null)
            setDialogOpen(true)
          }}
        >
          <Plus className="mr-2 size-4" />
          + Unggahan Baru
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">Gagal memuat daftar unggahan.</p>}
      {!error && rows === null && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {rows !== null && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Belum ada unggahan tercatat. Klik “+ Unggahan Baru” untuk mencatat publikasi pertama.
        </p>
      )}
      {rows !== null && rows.length > 0 && filtered.length === 0 && (
        <p className="text-sm text-muted-foreground">Tidak ada unggahan yang cocok dengan filter.</p>
      )}

      {filtered.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Content</TableHead>
                <TableHead>Platform</TableHead>
                <TableHead>Akun Sosmed</TableHead>
                <TableHead>Tanggal Upload</TableHead>
                <TableHead>Catatan</TableHead>
                <TableHead className="text-right">Link &amp; Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="max-w-56 font-medium">
                    <div className="flex items-center gap-2">
                      <span className="truncate">{u.contentName}</span>
                      {u.contentType && (
                        <Badge variant="outline" className="shrink-0">
                          {TYPE_LABELS[u.contentType] ?? u.contentType}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{PLATFORM_LABELS[u.platform] ?? u.platform}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span>{u.accountName}</span>
                      <Badge variant={u.handledBy === 'agent' ? 'default' : 'outline'} className="shrink-0">
                        {u.handledBy === 'agent' ? 'Agent' : 'Staff'}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell>{formatDay(u.uploadedAt)}</TableCell>
                  <TableCell className="max-w-40 truncate text-muted-foreground">{u.notes ?? '—'}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" asChild title="Buka postingan">
                        <a href={u.linkUpload} target="_blank" rel="noopener noreferrer">
                          <ExternalLink />
                        </a>
                      </Button>
                      <Button variant="ghost" size="icon-sm" title="Salin link" onClick={() => void copyLink(u.linkUpload)}>
                        <Copy />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="Edit"
                        onClick={() => {
                          setEditing(u)
                          setDialogOpen(true)
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="Hapus"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setPendingDelete(u)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <NewUnggahanDialog
        unggahan={editing}
        contents={contents}
        accounts={accounts}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onChanged={() => void load()}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Unggahan?</AlertDialogTitle>
            <AlertDialogDescription>
              Catatan publikasi “{pendingDelete?.contentName}” di {pendingDelete ? PLATFORM_LABELS[pendingDelete.platform] : ''}{' '}
              akan dihapus. Content dan akunnya tidak ikut terhapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Hapus</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
