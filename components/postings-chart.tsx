'use client'

import { useEffect, useState } from 'react'
import { Area, AreaChart, CartesianGrid, XAxis } from 'recharts'

import { useIsMobile } from '@/hooks/use-mobile'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export interface DailyPosting {
  date: string // YYYY-MM-DD
  comments: number
}

const chartConfig = {
  comments: {
    label: 'Komentar',
    color: 'var(--primary)',
  },
} satisfies ChartConfig

export function PostingsChart({ data, fixedRange = false }: { data: DailyPosting[]; fixedRange?: boolean }) {
  const isMobile = useIsMobile()
  const [timeRange, setTimeRange] = useState('90d')

  useEffect(() => {
    if (isMobile) setTimeRange('7d')
  }, [isMobile])

  const days = timeRange === '7d' ? 7 : timeRange === '30d' ? 30 : 90
  const referenceDate = new Date()
  const startDate = new Date(referenceDate)
  startDate.setDate(startDate.getDate() - days)

  // fixedRange: the caller already narrowed the data (date filter applied) — show it as-is.
  const filteredData = fixedRange ? data : data.filter((item) => new Date(item.date) >= startDate)
  const total = filteredData.reduce((sum, item) => sum + item.comments, 0)

  return (
    <Card className="@container/card">
      <CardHeader>
        <CardTitle>Komentar tersebar</CardTitle>
        <CardDescription>
          <span className="hidden @[540px]/card:block">Jumlah komentar per hari — total {total} pada rentang ini</span>
          <span className="@[540px]/card:hidden">Total {total} pada rentang ini</span>
        </CardDescription>
        {!fixedRange && (
          <CardAction>
            <ToggleGroup
              type="single"
              value={timeRange}
              onValueChange={(v) => v && setTimeRange(v)}
              variant="outline"
              className="hidden *:data-[slot=toggle-group-item]:px-4! @[767px]/card:flex"
            >
              <ToggleGroupItem value="90d">90 hari</ToggleGroupItem>
              <ToggleGroupItem value="30d">30 hari</ToggleGroupItem>
              <ToggleGroupItem value="7d">7 hari</ToggleGroupItem>
            </ToggleGroup>
            <Select value={timeRange} onValueChange={setTimeRange}>
              <SelectTrigger
                className="flex w-40 **:data-[slot=select-value]:block **:data-[slot=select-value]:truncate @[767px]/card:hidden"
                size="sm"
                aria-label="Pilih rentang waktu"
              >
                <SelectValue placeholder="90 hari" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="90d" className="rounded-lg">
                  90 hari
                </SelectItem>
                <SelectItem value="30d" className="rounded-lg">
                  30 hari
                </SelectItem>
                <SelectItem value="7d" className="rounded-lg">
                  7 hari
                </SelectItem>
              </SelectContent>
            </Select>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="px-2 pt-4 sm:px-6 sm:pt-6">
        {total === 0 ? (
          <p className="flex h-[250px] items-center justify-center text-sm text-muted-foreground">
            Belum ada komentar tersebar pada rentang ini.
          </p>
        ) : (
          <ChartContainer config={chartConfig} className="aspect-auto h-[250px] w-full">
            <AreaChart data={filteredData}>
              <defs>
                <linearGradient id="fillComments" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-comments)" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="var(--color-comments)" stopOpacity={0.1} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="date"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={32}
                tickFormatter={(value) =>
                  new Date(value).toLocaleDateString('id-ID', { month: 'short', day: 'numeric' })
                }
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    labelFormatter={(value) =>
                      new Date(value).toLocaleDateString('id-ID', { month: 'long', day: 'numeric', year: 'numeric' })
                    }
                    indicator="dot"
                  />
                }
              />
              <Area
                dataKey="comments"
                type="natural"
                fill="url(#fillComments)"
                stroke="var(--color-comments)"
                stackId="a"
              />
            </AreaChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  )
}
