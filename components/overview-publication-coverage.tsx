'use client'

import { useId, useMemo, useState } from 'react'
import { useTable, type ColumnDef } from '@tanstack/react-table'
import { DataGrid, DataGridContainer, dataGridFeatures, type DataGridFeatures } from '@/components/reui/data-grid/data-grid'
import { DataGridTable } from '@/components/reui/data-grid/data-grid-table'
import { DataGridScrollArea } from '@/components/reui/data-grid/data-grid-scroll-area'
import Link from 'next/link'
import { ArrowUpRight, Check, Circle, Clock, LoaderCircle, TriangleAlert, UserRoundX } from 'lucide-react'
import { Bar, BarChart, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { OverviewStatCard } from '@/components/examples/c-card-15'
import type { CoveragePlatform, CoverageState, OverviewCoverage } from '@/lib/overview-coverage'
import { formatCount } from '@/lib/format'

const STATES = ['published', 'pending', 'progress', 'issues', 'noAccount'] as const
const LABELS: Record<CoverageState, string> = {
  published: 'Sudah tayang', pending: 'Menunggu', progress: 'Diproses', issues: 'Gagal / periksa', noAccount: 'Belum ada akun',
}
const chartConfig = {
  published: { label: LABELS.published, color: 'var(--success)', icon: Check },
  pending: { label: LABELS.pending, theme: { light: 'var(--chart-3)', dark: 'var(--chart-1)' }, icon: Clock },
  progress: { label: LABELS.progress, color: 'var(--info)', icon: LoaderCircle },
  issues: { label: LABELS.issues, color: 'var(--destructive)', icon: TriangleAlert },
  noAccount: { label: LABELS.noAccount, color: 'var(--warning)', icon: UserRoundX },
} satisfies ChartConfig

const stateVariant = {
  published: 'success-light', pending: 'primary-light', progress: 'info-light', issues: 'destructive-light', noAccount: 'warning-light',
} as const

type CoverageFilter = CoverageState | 'unpublished' | 'all'

// Reuse the horizontal BarChart composition from ReUI c-chart-12.
export function OverviewPublicationCoverage({ coverage }: { coverage: OverviewCoverage }) {
  const patternId = `coverage-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const [platform, setPlatform] = useState<CoveragePlatform>('tiktok')
  const [filter, setFilter] = useState<CoverageFilter>('unpublished')
  const [page, setPage] = useState(0)
  const filtered = coverage.items.filter(item => filter === 'all' || (filter === 'unpublished' ? item.states[platform] !== 'published' : item.states[platform] === filter))
  const pageCount = Math.max(1, Math.ceil(filtered.length / 10))
  const currentPage = Math.min(page, pageCount - 1)
  const visible = filtered.slice(currentPage * 10, currentPage * 10 + 10)
  const choose = (nextPlatform: CoveragePlatform, nextFilter: CoverageFilter) => {
    setPlatform(nextPlatform)
    setFilter(nextFilter)
    setPage(0)
  }

  const columns = useMemo<ColumnDef<DataGridFeatures, OverviewCoverage['items'][number]>[]>(() => [
    { id: 'content', accessorKey: 'code', header: 'Content', size: 120 },
    ...coverage.byPlatform.map(row => ({
      id: row.platform,
      header: row.label,
      size: 170,
      cell: ({ row: item }: { row: { original: OverviewCoverage['items'][number] } }) => {
        const state = item.original.states[row.platform]
        return <Badge variant={stateVariant[state]}>{state === 'published' ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}{LABELS[state]}</Badge>
      },
    })),
    { id: 'action', header: 'Buka', size: 64, cell: ({ row }) => <Button variant="ghost" size="icon-sm" asChild><Link href={`/content?item=${encodeURIComponent(row.original.id)}`} aria-label={`Buka Content ${row.original.code}`}><ArrowUpRight aria-hidden="true" /></Link></Button> },
  ], [coverage.byPlatform])
  const table = useTable({ features: dataGridFeatures, columns, data: visible, manualPagination: true, getRowId: row => row.id })

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="overview-coverage">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="overview-coverage" className="text-sm font-semibold">Cakupan publikasi</h2>
        <Badge variant="outline">Saat ini</Badge>
      </div>
      <p className="text-xs text-muted-foreground">Seluruh library pada empat platform Workspace, tidak mengikuti filter periode. Sudah tayang berdasarkan catatan Unggahan, bukan pemeriksaan live.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <OverviewStatCard title="Content belum lengkap" value={formatCount(coverage.unpublishedContentCount)} description={`Dari ${formatCount(coverage.totalContents)} Content unik, belum tercatat tayang di setidaknya satu platform.`} />
        <OverviewStatCard title="Target belum tayang" value={formatCount(coverage.unpublishedTargetCount)} description="Jumlah pasangan Content × platform. Satu Content dapat memiliki hingga empat target belum tayang." />
      </div>
      <Card className="min-w-0 w-full">
        <CardHeader>
          <CardTitle>Publikasi per platform</CardTitle>
          <CardDescription>Klik angka belum tayang pada tab Data untuk melihat Content-nya.</CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          <Tabs defaultValue="chart">
            <TabsList aria-label="Tampilan cakupan publikasi">
              <TabsTrigger value="chart">Grafik</TabsTrigger>
              <TabsTrigger value="table">Data</TabsTrigger>
            </TabsList>
            <TabsContent value="chart">
              {coverage.totalContents === 0 ? <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">Belum ada Content di library.</p> : (
                <ChartContainer config={chartConfig} className="h-80 w-full aspect-auto" aria-label="Status publikasi Content pada setiap platform">
                  <BarChart accessibilityLayer data={coverage.byPlatform} layout="vertical" margin={{ left: 0, right: 12, bottom: 8 }} barCategoryGap="35%">
                    <defs>
                      <pattern id={`${patternId}-noAccount`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                        <rect width="8" height="8" fill="var(--color-noAccount)" /><line x1="0" y1="0" x2="0" y2="8" stroke="var(--card)" strokeWidth="2" />
                      </pattern>
                      <pattern id={`${patternId}-progress`} width="8" height="8" patternUnits="userSpaceOnUse">
                        <rect width="8" height="8" fill="var(--color-progress)" /><circle cx="4" cy="4" r="1.5" fill="var(--card)" />
                      </pattern>
                    </defs>
                    <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} tickMargin={10} width={82} />
                    <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} domain={[0, coverage.totalContents]} />
                    <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltipContent hideIndicator />} />
                    <ChartLegend content={<ChartLegendContent className="flex-wrap" />} />
                    {STATES.map(state => <Bar key={state} dataKey={state} stackId="coverage" maxBarSize={28} fill={state === 'noAccount' || state === 'progress' ? `url(#${patternId}-${state})` : `var(--color-${state})`} stroke="var(--card)" strokeWidth={2} isAnimationActive={false} />)}
                  </BarChart>
                </ChartContainer>
              )}
            </TabsContent>
            <TabsContent value="table">
              <Table aria-label="Cakupan publikasi per platform">
                <TableHeader><TableRow><TableHead>Platform</TableHead><TableHead>Belum tayang</TableHead>{STATES.map(state => <TableHead key={state}>{LABELS[state]}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{coverage.byPlatform.map(row => <TableRow key={row.platform}>
                  <TableCell>{row.label}</TableCell>
                  <TableCell><Button variant="link" size="sm" onClick={() => choose(row.platform, 'unpublished')} aria-label={`${row.unpublished} Content belum tayang di ${row.label}`}>{formatCount(row.unpublished)}</Button></TableCell>
                  {STATES.map(state => <TableCell key={state}><Button variant="link" size="sm" onClick={() => choose(row.platform, state)} aria-label={`${LABELS[state]} di ${row.label}: ${row[state]} Content`}>{formatCount(row[state])}</Button></TableCell>)}
                </TableRow>)}</TableBody>
              </Table>
            </TabsContent>
          </Tabs>
          <p className="text-xs text-muted-foreground">Menunggu bukan berarti siap publish: produk, materi, dan prasyarat platform tetap perlu dilengkapi. Kegagalan Komentar Sendiri tidak membatalkan status postingan utama yang sudah tayang.</p>
        </CardContent>
      </Card>
      <Card className="min-w-0 w-full">
        <CardHeader>
          <CardTitle>Daftar Content</CardTitle>
          <CardDescription>{formatCount(filtered.length)} Content sesuai filter. Buka Content untuk melihat rincian dan melanjutkan publikasi.</CardDescription>
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={platform} onValueChange={value => choose(value as CoveragePlatform, filter)}>
              <SelectTrigger className="w-36" aria-label="Platform cakupan"><SelectValue /></SelectTrigger>
              <SelectContent><SelectGroup>{coverage.byPlatform.map(row => <SelectItem key={row.platform} value={row.platform}>{row.label}</SelectItem>)}</SelectGroup></SelectContent>
            </Select>
            <Select value={filter} onValueChange={value => choose(platform, value as CoverageFilter)}>
              <SelectTrigger className="w-44" aria-label="Status publikasi"><SelectValue /></SelectTrigger>
              <SelectContent><SelectGroup><SelectItem value="all">Semua status</SelectItem><SelectItem value="unpublished">Belum tayang</SelectItem>{STATES.map(state => <SelectItem key={state} value={state}>{LABELS[state]}</SelectItem>)}</SelectGroup></SelectContent>
            </Select>
          </div>
          <DataGrid table={table} recordCount={filtered.length} emptyMessage="Tidak ada Content yang sesuai filter." tableLayout={{ width: 'fixed' }}>
            <DataGridContainer><DataGridScrollArea className="w-full"><DataGridTable /></DataGridScrollArea></DataGridContainer>
          </DataGrid>
          {pageCount > 1 && <div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Halaman {currentPage + 1} dari {pageCount}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Sebelumnya</Button><Button variant="outline" size="sm" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Berikutnya</Button></div></div>}
        </CardContent>
      </Card>
    </section>
  )
}
