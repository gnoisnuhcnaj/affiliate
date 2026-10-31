'use client'

import { MoreVertical, Pencil, History, MessageCircleIcon } from 'lucide-react'
import type { ColumnDef } from '@tanstack/react-table'
import type { DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { creatorSpacePaymentLabel, CREATOR_SPACE_STATUS_LABELS, type CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
function StatusUnread({ row, onOpenDiscussion }: { row: CreatorSpaceSubmissionView; onOpenDiscussion?: (row: CreatorSpaceSubmissionView) => void }) {
  const count = row.unreadDiscussionCount ?? (row.unreadDiscussionAuthors ?? []).reduce((total, author) => total + author.count, 0)
  if (count <= 0) return null
  return <Button type="button" variant="ghost" size="sm" className="relative size-7 shrink-0 p-0 hover:bg-transparent dark:hover:bg-transparent" aria-label={`Buka diskusi ${row.submissionCode}, ${count} pesan belum dibaca`} onClick={event => { event.stopPropagation(); onOpenDiscussion?.({ ...row, firstUnreadRevisionId: row.firstUnreadRevisionId ?? row.unreadDiscussionAuthors?.[0]?.firstUnreadRevisionId }) }}><MessageCircleIcon aria-hidden="true" /><Badge variant="destructive" radius="full" className="absolute -top-1 -right-1 border-2 border-background">{count}</Badge></Button>
}

interface Actions {
  onSelect: (id: string) => void
  onHistory: (id: string) => void
  onOpenDiscussion?: (row: CreatorSpaceSubmissionView) => void
  onReview?: (row: CreatorSpaceSubmissionView, decision: 'approved' | 'rejected') => void
  onRevise?: (row: CreatorSpaceSubmissionView) => void
  onEdit?: (row: CreatorSpaceSubmissionView) => void
  onPayment?: (row: CreatorSpaceSubmissionView) => void
  onRegister?: (row: CreatorSpaceSubmissionView) => void
  owner?: boolean
}
export function creatorSpaceColumns({ onSelect, onHistory, onReview, onRevise, onEdit = onRevise, onPayment, onRegister, owner, onOpenDiscussion }: Actions): ColumnDef<DataGridFeatures, CreatorSpaceSubmissionView>[] {
  const columns: ColumnDef<DataGridFeatures, CreatorSpaceSubmissionView>[] = [
    { id: 'status', size: 132, minSize: 120, enableResizing: true, header: ({ column }) => <DataGridColumnHeader title="Status" column={column} visibility />, cell: ({ row }) => <div className="flex items-center gap-2 whitespace-nowrap">{onReview && row.original.status === 'need_review' ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-auto border-0 p-0" aria-label={`Ubah status ${row.original.submissionCode}`}><Badge variant="warning-light">Review</Badge></Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={() => { onReview(row.original, 'approved') }}>Approve</DropdownMenuItem><DropdownMenuItem onSelect={() => { onReview(row.original, 'rejected') }}>Revise</DropdownMenuItem></DropdownMenuContent></DropdownMenu> : owner && onRevise && row.original.status === 'rejected' ? <Button variant="ghost" size="sm" className="h-auto border-0 p-0" aria-label={`Kirim revisi ${row.original.submissionCode}`} onClick={() => onRevise(row.original)}><Badge variant="destructive-light">Revise</Badge></Button> : <Badge variant={row.original.status === 'approved' ? 'success-light' : row.original.status === 'rejected' ? 'destructive-light' : 'warning-light'}>{CREATOR_SPACE_STATUS_LABELS[row.original.status]}</Badge>}<StatusUnread row={row.original} onOpenDiscussion={onOpenDiscussion} /></div> },
    { id: 'code', size: 160, accessorKey: 'submissionCode', header: ({ column }) => <DataGridColumnHeader title="Kode Konten" column={column} visibility />, cell: ({ row }) => <Button size="sm" variant="ghost" className="font-mono whitespace-nowrap" onClick={() => onSelect(row.original.id)}>{row.original.submissionCode}</Button> },
    { id: 'creator', size: 180, accessorKey: 'creatorName', header: ({ column }) => <DataGridColumnHeader title="Creator" column={column} visibility /> },
    { id: 'brand', size: 150, accessorKey: 'brand', header: ({ column }) => <DataGridColumnHeader title="Brand" column={column} visibility /> },
    { id: 'started', size: 170, accessorKey: 'createdAt', header: ({ column }) => <DataGridColumnHeader title="Tanggal Submit" column={column} visibility />, cell: ({ row }) => new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(row.original.createdAt)) },
    { id: 'completed', size: 160, accessorKey: 'completedOn', header: ({ column }) => <DataGridColumnHeader title="Tanggal Selesai" column={column} visibility />, cell: ({ row }) => row.original.completedOn ? new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${row.original.completedOn}T00:00:00+07:00`)) : '—' },
    { id: 'payment', size: 170, header: ({ column }) => <DataGridColumnHeader title="Payment" column={column} visibility />, cell: ({ row }) => creatorSpacePaymentLabel(row.original) === 'PAID' ? <Badge variant="success-light">PAID</Badge> : creatorSpacePaymentLabel(row.original) === 'Ready To Pay' ? owner || !onPayment ? <Badge variant="info-light">Ready To Pay</Badge> : <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-auto border-0 p-0" aria-label={`Payment ${row.original.submissionCode}`}><Badge variant="info-light">Ready To Pay</Badge></Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={() => onPayment?.(row.original)}>PAID</DropdownMenuItem></DropdownMenuContent></DropdownMenu> : null },
    { id: 'library', size: 170, header: ({ column }) => <DataGridColumnHeader title="Sycn To Library" column={column} visibility />, cell: ({ row }) => row.original.linkedContentId ? owner ? <Badge variant="outline">Terhubung</Badge> : <Button asChild size="sm" variant="outline"><a href={`/content?item=${row.original.linkedContentId}`}>Buka Content</a></Button> : onRegister && row.original.status === 'approved' ? <Button size="sm" variant="ghost" className="h-auto border-0 p-0" onClick={() => onRegister(row.original)}><Badge variant="info-light">Add to Library</Badge></Button> : null },
    { id: 'actions', size: 48, minSize: 48, maxSize: 48, meta: { cellClassName: 'text-right px-2' }, enableHiding: false, enableResizing: false, header: () => null, cell: ({ row }) => <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={`Aksi ${row.original.submissionCode}`} onClick={event => event.stopPropagation()}><MoreVertical aria-hidden="true" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" onClick={event => event.stopPropagation()}>{owner && onEdit && <DropdownMenuItem disabled={row.original.status === 'approved'} onSelect={() => onEdit(row.original)}><Pencil aria-hidden="true" />Edit</DropdownMenuItem>}<DropdownMenuItem onSelect={() => onHistory(row.original.id)}><History aria-hidden="true" />Riwayat</DropdownMenuItem></DropdownMenuContent></DropdownMenu> },
  ]
  return owner ? columns.filter(column => column.id !== 'library' && column.id !== 'creator') : columns
}
