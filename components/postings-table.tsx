'use client'

import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCount, timeAgo } from '@/lib/format'

export interface PostingRow {
  id: string
  captionUsed: string
  accountUsername: string
  targetPostUrl: string
  commentPermalink: string
  postedAt: string
}

function ExternalLinkCell({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary hover:underline"
    >
      {label}
      <ExternalLink className="size-3.5" />
    </a>
  )
}

const columns: ColumnDef<PostingRow>[] = [
  {
    accessorKey: 'captionUsed',
    header: 'Caption',
    cell: ({ row }) => <span className="line-clamp-1 max-w-72">{row.original.captionUsed}</span>,
  },
  {
    accessorKey: 'accountUsername',
    header: 'Akun',
    cell: ({ row }) => <span className="font-medium">@{row.original.accountUsername}</span>,
  },
  {
    accessorKey: 'targetPostUrl',
    header: 'Postingan target',
    cell: ({ row }) => <ExternalLinkCell href={row.original.targetPostUrl} label="Buka postingan" />,
  },
  {
    accessorKey: 'postedAt',
    header: 'Waktu',
    cell: ({ row }) => <span className="text-muted-foreground">{timeAgo(row.original.postedAt)}</span>,
  },
  {
    accessorKey: 'commentPermalink',
    header: 'Komentar',
    cell: ({ row }) => <ExternalLinkCell href={row.original.commentPermalink} label="Lihat komentar" />,
  },
]

export function PostingsTable({ postings }: { postings: PostingRow[] }) {
  const table = useReactTable({
    data: postings,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 8 } },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Komentar terbaru</CardTitle>
        <CardDescription>{formatCount(postings.length)} komentar berhasil tersebar</CardDescription>
      </CardHeader>
      <CardContent>
        {postings.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Belum ada komentar tersebar. Task akan berjalan begitu agent mengeksekusi hasil hunting.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex items-center justify-end gap-2 pt-4">
              <Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
                <ChevronLeft />
                Sebelumnya
              </Button>
              <span className="text-sm text-muted-foreground">
                {table.getState().pagination.pageIndex + 1} / {table.getPageCount()}
              </span>
              <Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
                Berikutnya
                <ChevronRight />
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
