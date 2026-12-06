'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { OverviewStatCard } from '@/components/examples/c-card-15'
import { OverviewDailyChart } from '@/components/examples/c-chart-1'
import { OverviewPlatformChart } from '@/components/examples/c-chart-12'
import { OverviewPublicationCoverage } from '@/components/overview-publication-coverage'
import { MobileNavigationAvatar } from '@/components/mobile-navigation'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { OverviewData } from '@/lib/overview'
import { formatCount } from '@/lib/format'

function timestampLabel(value: string) {
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function periodLabel(start: string, end: string) {
  const format = (value: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date(`${value}T00:00:00+07:00`))
  return start === end ? format(start) : `${format(start)} – ${format(end)}`
}

export function OverviewDashboard({ data }: { data: OverviewData }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const { content, uploads, creatorSpace, agent, accounts, mobileFarm, period } = data
  const hasBacklog = !!(creatorSpace || uploads)
  const hasModules = !!(content || uploads || creatorSpace || agent || accounts || mobileFarm)

  return (
    <div className="flex min-w-0 flex-col gap-6" aria-busy={pending}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex w-full items-center justify-between gap-3 md:w-auto">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
            <p className="text-sm text-muted-foreground">Hasil kerja dan langkah berikutnya.</p>
          </div>
          <MobileNavigationAvatar />
        </div>
        <div className="flex items-center gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={period.range} disabled={pending} aria-label="Periode ringkasan" onValueChange={value => {
            if (value) startTransition(() => router.push(`/?range=${value}`, { scroll: false }))
          }}>
            <ToggleGroupItem value="today">Hari ini</ToggleGroupItem>
            <ToggleGroupItem value="7d">7 hari</ToggleGroupItem>
            <ToggleGroupItem value="30d">30 hari</ToggleGroupItem>
          </ToggleGroup>
          <Button variant="outline" size="icon-sm" aria-label="Perbarui Overview" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
            {pending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
          </Button>
        </div>
      </header>

      {(content || uploads) && <section className="flex flex-col gap-3" aria-labelledby="overview-output">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="overview-output" className="text-sm font-semibold">Hasil dalam periode</h2>
          <p className="text-xs text-muted-foreground">{periodLabel(period.startDate, period.endDate)} WIB</p>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          {content && <OverviewStatCard title="Content baru" value={formatCount(content.newCount)} description="Content yang masuk ke library pada periode ini." href="/content" />}
          {uploads && <OverviewStatCard title="Unggahan tayang" value={formatCount(uploads.count)} description={`Dari ${formatCount(uploads.uniqueContentCount)} Content unik. Satu Content bisa tayang di beberapa platform.`} href="/uploaded" />}
        </div>
      </section>}

      {hasBacklog && <section className="flex flex-col gap-3" aria-labelledby="overview-backlog">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="overview-backlog" className="text-sm font-semibold">Perlu ditangani</h2>
          <Badge variant="outline">Saat ini</Badge>
        </div>
        <p className="text-xs text-muted-foreground">Pekerjaan terbuka, tidak mengikuti filter periode. Satu submission dapat muncul di lebih dari satu kategori.</p>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {creatorSpace && <>
            <OverviewStatCard title="Menunggu review" value={formatCount(creatorSpace.needReviewCount)} description={creatorSpace.oldestNeedReviewSubmittedAt ? `Versi terlama dikirim ${`${timestampLabel(creatorSpace.oldestNeedReviewSubmittedAt)} WIB`}.` : 'Belum ada submission yang menunggu review.'} href="/creator-space?filter=need_review" badge={creatorSpace.needReviewCount > 0 ? { label: 'Review', variant: 'warning-light' } : undefined} />
            <OverviewStatCard title="Ready To Pay" value={formatCount(creatorSpace.approvedUnpaidCount)} description="Submission approved yang belum ditandai PAID, bukan nominal uang." href="/creator-space?filter=ready_to_pay" />
            {creatorSpace.approvedUnlinkedCount !== undefined && <OverviewStatCard title="Siap Add to Library" value={formatCount(creatorSpace.approvedUnlinkedCount)} description="Submission approved yang belum ditautkan ke Content." href="/creator-space?filter=add_to_library" />}
          </>}
          {uploads?.publicationIssues && <OverviewStatCard title="Masalah publikasi" value={formatCount(uploads.publicationIssues.failedCount + uploads.publicationIssues.unknownCount)} description={`${formatCount(uploads.publicationIssues.failedCount)} gagal, ${formatCount(uploads.publicationIssues.unknownCount)} perlu diperiksa. Periksa hasil sebelum mencoba ulang.`} href={uploads.publicationIssues.firstContentId ? `/content?item=${encodeURIComponent(uploads.publicationIssues.firstContentId)}` : '/content'} badge={uploads.publicationIssues.failedCount + uploads.publicationIssues.unknownCount > 0 ? { label: 'Periksa', variant: 'destructive-light' } : undefined} />}
          {uploads && <OverviewStatCard title="Keranjang TikTok" value={formatCount(uploads.incompleteTikTokCartCount)} description={mobileFarm ? `${formatCount(mobileFarm.readyToCartCount)} siap dijadwalkan ke HP dari ${formatCount(uploads.incompleteTikTokCartCount)} unggahan yang belum lengkap keranjang.` : 'Unggahan dengan produk yang belum ditandai masuk keranjang.'} href="/uploaded?cart=incomplete" badge={mobileFarm && mobileFarm.readyToCartCount > 0 ? { label: `${formatCount(mobileFarm.readyToCartCount)} Siap`, variant: 'warning-light' } : undefined} />}
        </div>
      </section>}

      {data.coverage && <OverviewPublicationCoverage coverage={data.coverage} />}

      {uploads && <section aria-label="Grafik publikasi" className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <OverviewDailyChart data={uploads.daily} />
        <OverviewPlatformChart data={uploads.byPlatform} />
      </section>}

      {(agent || accounts || mobileFarm) && <section className="flex flex-col gap-3" aria-labelledby="overview-automation">
        <div className="flex flex-wrap items-center gap-2"><h2 id="overview-automation" className="text-sm font-semibold">Automasi</h2><Badge variant="outline">Saat ini</Badge></div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {mobileFarm && (() => {
            const brokenSlots = mobileFarm.brokenAccountSlotsCount ?? 0
            return (
              <OverviewStatCard
                title="HP Kantor (Mobile MCP)"
                value={`${formatCount(mobileFarm.onlineDevicesCount)}/${formatCount(mobileFarm.totalDevicesCount)} HP online`}
                description={`${formatCount(mobileFarm.scheduledUpcomingCount)} jadwal antre, ${formatCount(mobileFarm.completedTodayCount)} selesai hari ini, ${formatCount(mobileFarm.issuesTodayCount)} kendala hari ini.${brokenSlots > 0 ? ` ${formatCount(brokenSlots)} sesi akun perlu dicek (logout/salah akun/app kosong).` : ''}`}
                href="/accounts"
                badge={
                  mobileFarm.totalDevicesCount === 0
                    ? { label: 'Belum terpasang', variant: 'outline' }
                    : brokenSlots > 0
                      ? { label: `${formatCount(brokenSlots)} Akun Perlu Cek`, variant: 'destructive-light' }
                      : mobileFarm.onlineDevicesCount > 0
                        ? { label: 'Terhubung', variant: 'success-light' }
                        : { label: 'HP Offline', variant: 'warning-light' }
                }
              />
            )
          })()}
          {agent && <OverviewStatCard title="Hermes" value={`${formatCount(agent.commentsToday)} komentar hari ini`} description={`${formatCount(agent.pendingTasks)} task menunggu, ${formatCount(agent.failedTasks)} gagal. ${agent.lastHeartbeatAt ? `Heartbeat terakhir ${`${timestampLabel(agent.lastHeartbeatAt)} WIB`}.` : 'Belum ada heartbeat tercatat.'}`} href="/auto-comment" badge={{ label: agent.heartbeatRecent ? 'Heartbeat < 1 jam' : 'Tanpa heartbeat terbaru', variant: agent.heartbeatRecent ? 'success-light' : 'warning-light' }} />}
          {accounts && <OverviewStatCard title="Koneksi Automate Tools" value={formatCount(accounts.connections.disconnectedCount + accounts.connections.wrongAccountCount)} description={`${formatCount(accounts.connections.connectedCount)} connected, ${formatCount(accounts.connections.disconnectedCount)} disconnected, ${formatCount(accounts.connections.wrongAccountCount)} wrong account, ${formatCount(accounts.connections.uncheckedCount)} belum terverifikasi. Berdasarkan pemeriksaan tersimpan, bukan status live.`} href="/accounts" />}
        </div>
      </section>}
      {!hasModules && <p className="text-sm text-muted-foreground">Belum ada ringkasan untuk akses halaman Anda. Hubungi admin untuk menyesuaikan akses.</p>}
      <p className="text-xs text-muted-foreground">Data dimuat {new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }).format(new Date(data.generatedAt))} WIB. Perbarui untuk melihat perubahan terbaru.</p>
    </div>
  )
}
