import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'

// Adapted from ReUI c-card-15: replace demo trends and menu with real work.
export function OverviewStatCard({ title, value, description, href, badge }: {
  title: string
  value: string
  description: string
  href?: string
  badge?: { label: string; variant: 'outline' | 'warning-light' | 'destructive-light' | 'success-light' }
}) {
  return (
    <Card className="min-w-0 w-full">
      <CardHeader>
        <CardDescription>{title}</CardDescription>
        <CardTitle className="sr-only">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
          {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
        </div>
        <div className="flex flex-col gap-2.5">
          <Separator />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">{description}</p>
            {href && (
              <Button variant="ghost" size="icon-sm" asChild>
                <Link href={href} aria-label={`Buka ${title}`}><ArrowUpRight aria-hidden="true" /></Link>
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
