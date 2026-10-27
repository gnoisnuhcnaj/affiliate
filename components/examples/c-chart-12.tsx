'use client'

import { Bar, BarChart, LabelList, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const chartConfig = {
  count: { label: 'Unggahan', theme: { light: 'var(--chart-3)', dark: 'var(--chart-1)' } },
} satisfies ChartConfig

// ReUI c-chart-12: one magnitude series, platforms identified by direct labels.
export function OverviewPlatformChart({ data }: { data: Array<{ platform: string; label: string; count: number }> }) {
  return (
    <Card className="min-w-0 w-full">
      <CardHeader>
        <CardTitle>Distribusi platform</CardTitle>
        <CardDescription>Jumlah Unggahan tayang pada periode pilihan.</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="chart">
          <TabsList aria-label="Tampilan distribusi platform">
            <TabsTrigger value="chart">Grafik</TabsTrigger>
            <TabsTrigger value="table">Data</TabsTrigger>
          </TabsList>
          <TabsContent value="chart">
            {!data.some(row => row.count > 0) ? (
              <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">Belum ada distribusi pada periode ini.</p>
            ) : (
              <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto" aria-label="Jumlah Unggahan menurut platform">
                <BarChart accessibilityLayer data={data} layout="vertical" margin={{ left: 0, right: 40, top: 12 }} barCategoryGap="30%">
                  <YAxis type="category" dataKey="label" tickLine={false} tickMargin={10} axisLine={false} width={82} />
                  <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} hide />
                  <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltipContent />} />
                  <Bar dataKey="count" fill="var(--color-count)" maxBarSize={24} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                    <LabelList dataKey="count" position="right" offset={8} className="fill-foreground" fontSize={12} />
                  </Bar>
                </BarChart>
              </ChartContainer>
            )}
          </TabsContent>
          <TabsContent value="table" className="max-h-72 overflow-y-auto">
            <Table aria-label="Data Unggahan menurut platform">
              <TableHeader><TableRow><TableHead>Platform</TableHead><TableHead className="text-right">Unggahan</TableHead></TableRow></TableHeader>
              <TableBody>{data.map(row => <TableRow key={row.platform}><TableCell>{row.label}</TableCell><TableCell className="text-right tabular-nums">{row.count}</TableCell></TableRow>)}</TableBody>
            </Table>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
