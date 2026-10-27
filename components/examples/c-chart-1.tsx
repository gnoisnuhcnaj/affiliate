'use client'

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const chartConfig = {
  count: { label: 'Unggahan', theme: { light: 'var(--chart-3)', dark: 'var(--chart-1)' } },
} satisfies ChartConfig

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(`${date}T00:00:00+07:00`))
}

// ReUI c-chart-1, with daily publication counts instead of sample revenue.
export function OverviewDailyChart({ data }: { data: Array<{ date: string; count: number }> }) {
  const total = data.reduce((sum, row) => sum + row.count, 0)
  return (
    <Card className="min-w-0 w-full">
      <CardHeader>
        <CardTitle>Tren Unggahan</CardTitle>
        <CardDescription>Jumlah tayang per hari, mengikuti tanggal WIB.</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="chart">
          <TabsList aria-label="Tampilan tren Unggahan">
            <TabsTrigger value="chart">Grafik</TabsTrigger>
            <TabsTrigger value="table">Data</TabsTrigger>
          </TabsList>
          <TabsContent value="chart">
            {total === 0 ? (
              <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">Belum ada Unggahan pada periode ini.</p>
            ) : (
              <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto" aria-label="Jumlah Unggahan per hari">
                <BarChart accessibilityLayer data={data} margin={{ top: 12, right: 12, left: -20 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={dateLabel} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={48} />
                  <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltipContent labelFormatter={(value) => typeof value === 'string' ? dateLabel(value) : value} />} />
                  <Bar dataKey="count" fill="var(--color-count)" maxBarSize={32} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ChartContainer>
            )}
          </TabsContent>
          <TabsContent value="table" className="max-h-72 overflow-y-auto">
            <Table aria-label="Data Unggahan per hari">
              <TableHeader><TableRow><TableHead>Tanggal WIB</TableHead><TableHead className="text-right">Unggahan</TableHead></TableRow></TableHeader>
              <TableBody>{data.map(row => <TableRow key={row.date}><TableCell>{dateLabel(row.date)}</TableCell><TableCell className="text-right tabular-nums">{row.count}</TableCell></TableRow>)}</TableBody>
            </Table>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
