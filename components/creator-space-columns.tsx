'use client'

import { DiscussionFollowers } from './discussion-followers'
import type { ColumnDef } from '@tanstack/react-table'
import type { DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridColumnHeader } from '@/components/reui/data-grid/data-grid-column-header'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { freelancePaymentLabel, FREELANCE_STATUS_LABELS, type FreelanceSubmissionView } from '@/lib/freelance-types'
interface Actions {
  onSelect: (id: string) => void
  onHistory: (id: string) => void
  onOpenDiscussion?: (row: FreelanceSubmissionView) => void
  onReview?: (row: FreelanceSubmissionView, decision: 'approved' | 'rejected') => void
  onRevise?: (row: FreelanceSubmissionView) => void
  onPayment?: (row: FreelanceSubmissionView) => void
  onRegister?: (row: FreelanceSubmissionView) => void
  owner?: boolean
}
export function creatorSpaceColumns({ onSelect, onHistory, onReview, onRevise, onPayment, onRegister, owner, onOpenDiscussion }: Actions): ColumnDef<DataGridFeatures, FreelanceSubmissionView>[] {
  return [
    { id: 'discussion', size: 120, header: ({ column }) => <DataGridColumnHeader title="Diskusi" column={column} visibility />, cell: ({ row }) => (row.original.unreadDiscussionCount ?? 0) > 0 ? <Button size="sm" variant="ghost" aria-label={`Buka diskusi ${row.original.submissionCode}`} onClick={(event) => { event.stopPropagation(); onOpenDiscussion?.(row.original) }}><Badge variant="info-light">{row.original.unreadDiscussionCount} baru</Badge></Button> : '—' },
    { id: 'status', size: 280, header: ({ column }) => <DataGridColumnHeader title="Status" column={column} visibility />, cell: ({ row }) => <div className="flex flex-wrap items-center gap-2">{onReview && row.original.status === 'need_review' ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-auto border-0 p-0" aria-label={`Ubah status ${row.original.submissionCode}`}><Badge variant="warning-light">Need Review</Badge></Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={() => { onReview(row.original, 'approved') }}>Approve</DropdownMenuItem><DropdownMenuItem onSelect={() => { onReview(row.original, 'rejected') }}>Need Revise</DropdownMenuItem></DropdownMenuContent></DropdownMenu> : owner && onRevise && row.original.status === 'rejected' ? <Button variant="ghost" size="sm" className="h-auto border-0 p-0" aria-label={`Kirim revisi ${row.original.submissionCode}`} onClick={() => onRevise(row.original)}><Badge variant="destructive-light">Need Revise</Badge></Button> : <Badge variant={row.original.status === 'approved' ? 'success-light' : row.original.status === 'rejected' ? 'destructive-light' : 'warning-light'}>{FREELANCE_STATUS_LABELS[row.original.status]}</Badge>}{(row.original.unreadDiscussionCount ?? 0) > 0 && <Button size="sm" variant="ghost" className="h-auto p-0" onClick={(event) => { event.stopPropagation(); onOpenDiscussion?.(row.original) }}><Badge variant="info-light">{row.original.unreadDiscussionCount} pesan baru</Badge></Button>}</div> },
    { id: 'code', size: 160, accessorKey: 'submissionCode', header: ({ column }) => <DataGridColumnHeader title="Kode Konten" column={column} visibility />, cell: ({ row }) => <Button size="sm" variant="ghost" className="font-mono whitespace-nowrap" onClick={() => onSelect(row.original.id)}>{row.original.submissionCode}</Button> },
    { id: 'followers', size: 180, header: ({ column }) => <DataGridColumnHeader title="Pengikut Diskusi" column={column} visibility />, cell: ({ row }) => <DiscussionFollowers followers={row.original.followers} /> },
    { id: 'creator', size: 180, accessorKey: 'freelancerName', header: ({ column }) => <DataGridColumnHeader title="Creator" column={column} visibility /> },
    { id: 'brand', size: 150, accessorKey: 'brand', header: ({ column }) => <DataGridColumnHeader title="Brand" column={column} visibility /> },
    { id: 'started', size: 170, accessorKey: 'createdAt', header: ({ column }) => <DataGridColumnHeader title="Tanggal Submit" column={column} visibility />, cell: ({ row }) => new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(row.original.createdAt)) },
    { id: 'completed', size: 160, accessorKey: 'completedOn', header: ({ column }) => <DataGridColumnHeader title="Tanggal Selesai" column={column} visibility />, cell: ({ row }) => row.original.completedOn ? new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${row.original.completedOn}T00:00:00+07:00`)) : '—' },
    { id: 'history', size: 120, header: ({ column }) => <DataGridColumnHeader title="Riwayat" column={column} visibility />, cell: ({ row }) => <Button size="sm" variant="ghost" onClick={() => void onHistory(row.original.id)}>Riwayat</Button> },
    { id: 'payment', size: 170, header: ({ column }) => <DataGridColumnHeader title="Payment" column={column} visibility />, cell: ({ row }) => freelancePaymentLabel(row.original) === 'PAID' ? <Badge variant="success-light">PAID</Badge> : freelancePaymentLabel(row.original) === 'Ready To Pay' ? !onPayment ? <Badge variant="warning-light">Ready To Pay</Badge> : <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-auto border-0 p-0" aria-label={`Payment ${row.original.submissionCode}`}><Badge variant="warning-light">Ready To Pay</Badge></Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem onSelect={() => onPayment?.(row.original)}>PAID</DropdownMenuItem></DropdownMenuContent></DropdownMenu> : null },
    { id: 'library', size: 170, header: ({ column }) => <DataGridColumnHeader title="Sycn To Library" column={column} visibility />, cell: ({ row }) => row.original.linkedContentId ? owner ? <Badge variant="outline">Terhubung</Badge> : <Button asChild size="sm" variant="outline"><a href={`/content?item=${row.original.linkedContentId}`}>Buka Content</a></Button> : onRegister && row.original.status === 'approved' ? <Button size="sm" variant="outline" onClick={() => onRegister(row.original)}>Add to Library</Button> : null },
  ]
}
