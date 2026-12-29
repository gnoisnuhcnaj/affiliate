'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckIcon, LinkIcon, PlayIcon, SparklesIcon, TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConnectClaudeDialog, readPhoneAgentAccess } from '@/components/connect-claude-guide'
import { Badge } from '@/components/reui/badge'
import {
  Stepper,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
} from '@/components/reui/stepper'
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
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { isUploadKind, WAITING_FOR_PERSON, type MobileFlowKind } from '@/connector/protocol/mobile-flow'
import { encodedMediaKey } from '@/lib/media-object-key'
import { metricLabel, orderedMetricKeys } from '@/lib/metrics-format'
import type { MobileMcpPlatform } from '@/lib/device-slot-types'
import {
  activeFlowVersion,
  isFlowRunOpen,
  type DeviceFlowView,
  type FlowRunStep,
  type FlowRunView,
  type FlowVersionView,
} from '@/lib/mobile-flow-types'
import { describePhoneJob, type LastPhoneJob } from '@/lib/phone-job-status'
import { cn } from '@/lib/utils'
import { formatWibStamp } from '@/lib/wib-time'
import {
  SmoothAccordionContent,
  SmoothAccordionItem,
  SmoothAccordionTrigger,
  copyWithToast,
} from './accounts-shared-ui'

export const DEVICE_FLOWS_ENDPOINT = '/api/internal-inventory/mobile-flows'

const OPEN_POLL_MS = 2500
const IDLE_POLL_MS = 15_000
/** How long the panel keeps looking for an agent after the command was copied. */
const AWAIT_AGENT_MS = 10 * 60_000

type Tone = 'muted' | 'success' | 'info' | 'warning' | 'destructive'

const TONE_TEXT: Record<Tone, string> = {
  muted: 'text-muted-foreground',
  success: 'text-success',
  info: 'text-info',
  warning: 'text-warning',
  destructive: 'text-destructive',
}

interface FlowSummary {
  label: string
  tone: Tone
  /** One sentence that says what is happening and what the user can do. */
  hint: string
}

interface FlowText {
  title: string
  subtitle: string
  learning: string
  testing: string
  ready: string
  live: string
  liveFailed: string
  broken: string
  unused: string
}

const FLOW_TEXT: Record<MobileFlowKind, FlowText> = {
  upload_post: {
    title: 'Upload Konten',
    subtitle: 'Pilih video, isi caption, posting',
    learning: 'Claude sedang mencoba langkah-langkah ini di HP. Tombol Posting terkunci selama belajar.',
    testing: 'HP sedang menjalankan langkahnya sendiri, tanpa Claude dan tanpa menerbitkan apa pun.',
    ready: 'lolos uji tanpa menerbitkan apa pun. Cek layar terakhirnya, lalu pakai versi ini.',
    live: 'Jadwal posting di HP ini memakai langkah ini. Kalau tidak cocok, upload berhenti sebelum ada yang terbit.',
    liveFailed: 'Upload terakhir berhenti di langkah bertanda merah, sebelum ada yang terbit.',
    broken: 'Tampilan aplikasi berubah di langkah bertanda merah. Upload di HP ini gagal dengan aman sampai dikalibrasi ulang.',
    unused: 'Belum ada versi yang dipakai, jadi upload memakai langkah bawaan yang mengambil video terbaru di galeri.',
  },
  upload_photos: {
    title: 'Upload Foto & Carousel',
    subtitle: 'Pilih foto berurutan, isi caption, posting',
    learning: 'Claude sedang mencoba langkah-langkah ini di HP. Tombol Posting terkunci selama belajar.',
    testing: 'HP sedang menjalankan langkahnya sendiri, tanpa Claude dan tanpa menerbitkan apa pun.',
    ready: 'lolos uji tanpa menerbitkan apa pun. Cek urutan fotonya di layar terakhir, lalu pakai versi ini.',
    live: 'Jadwal posting foto dan carousel di HP ini memakai langkah ini.',
    liveFailed: 'Upload terakhir berhenti di langkah bertanda merah. Tidak ada yang terbit.',
    broken: 'Tampilan aplikasi berubah di langkah bertanda merah, jadi carousel belum bisa diunggah lewat HP ini.',
    unused: 'Belum ada versi yang dipakai, jadi carousel belum bisa diunggah lewat HP ini.',
  },
  read_metrics: {
    title: 'Baca Performa',
    subtitle: 'Tayangan, suka, dan komentar postingan',
    learning: 'Claude sedang mencoba langkah-langkah ini di HP.',
    testing: 'HP sedang menjalankan langkahnya sendiri, tanpa Claude.',
    ready: 'lolos uji. Cek angkanya, lalu pakai versi ini.',
    live: 'Performa dibaca otomatis tiap 6 jam selama 7 hari pertama, lalu sekali sehari sampai 30 hari.',
    liveFailed: 'Pembacaan terakhir berhenti di langkah bertanda merah. Dicoba lagi otomatis.',
    broken: 'Tampilan aplikasi berubah, jadi pembacaan otomatis berhenti di langkah bertanda merah.',
    unused: 'Belum ada versi yang dipakai, jadi performa tidak dibaca otomatis.',
  },
}

/** A phone without its own flow: uploads still work with the built-in steps, reading does not. */
function describeUncalibrated(kind: MobileFlowKind, lastJob: LastPhoneJob | undefined): FlowSummary {
  if (kind === 'read_metrics') {
    return {
      label: 'Belum dicoba',
      tone: 'muted',
      hint: 'HP mencoba sendiri langkah yang sudah dikenal, sekitar 2 menit. Claude hanya perlu kalau ada yang tidak cocok.',
    }
  }
  const status = describePhoneJob(lastJob)
  return {
    ...status,
    hint:
      status.tone === 'destructive'
        ? `${lastJob?.message ?? 'Upload terakhir gagal.'} Coba dulu di HP ini untuk melihat langkah yang tidak cocok.`
        : 'HP mencoba sendiri langkah yang sudah dikenal, sekitar 2 menit, tanpa menerbitkan apa pun.',
  }
}

export function summarizeFlow(flow: DeviceFlowView, awaitingAgent: boolean, lastJob?: LastPhoneJob): FlowSummary {
  const { run } = flow
  const text = FLOW_TEXT[flow.kind]
  const active = activeFlowVersion(flow)
  const newest = flow.versions[0] ?? null

  if (run?.status === 'running' && run.mode === 'learn') {
    return isUploadKind(flow.kind) && !run.mediaReady
      ? { label: 'Menyiapkan contoh', tone: 'info', hint: 'Konten contoh sedang disalin ke HP. Claude mulai setelah itu.' }
      : { label: 'Claude sedang belajar', tone: 'info', hint: text.learning }
  }
  const question = run?.steps.find((step) => step.status === 'running' && step.message?.startsWith(WAITING_FOR_PERSON))
  if (run?.status === 'running' && question) {
    return { label: 'Butuh jawaban', tone: 'warning', hint: `${question.message} Setelah dijawab, ujinya lanjut sendiri.` }
  }
  if (run?.status === 'running') return { label: 'Sedang diuji', tone: 'info', hint: text.testing }
  if (run?.status === 'queued') {
    return { label: 'Menunggu uji', tone: 'info', hint: 'PC kantor akan mulai menguji dalam beberapa detik.' }
  }
  if (awaitingAgent) {
    return {
      label: 'Menunggu Claude',
      tone: 'info',
      hint: 'Perintah sudah disalin. Tempel di obrolan Claude, lalu langkahnya muncul di sini.',
    }
  }
  if (active?.broken) return { label: 'Perlu kalibrasi', tone: 'destructive', hint: text.broken }
  if (newest?.testedAt && !newest.broken && newest.status === 'draft') {
    return { label: 'Siap dipakai', tone: 'success', hint: `Versi ${newest.version} ${text.ready}` }
  }
  if (active) {
    // Whatever happened to a newer attempt, the live version keeps working.
    return {
      label: `Aktif · v${active.version}`,
      tone: 'success',
      hint:
        run?.status === 'failed' && run.mode === 'live'
          ? text.liveFailed
          : run?.status === 'failed' || run?.status === 'stalled'
            ? `Percobaan terakhir belum selesai. Versi ${active.version} tetap dipakai.`
            : text.live,
    }
  }
  if (run?.status === 'stalled') {
    return run.mode === 'learn'
      ? { label: 'Terhenti', tone: 'warning', hint: 'Claude berhenti memberi kabar. Lanjutkan di obrolannya atau mulai lagi.' }
      : { label: 'Belum diuji', tone: 'warning', hint: 'PC kantor belum mengambil uji ini. Pastikan PC menyala, Connector versi terbaru, dan HP tidak sedang posting.' }
  }
  if (run?.status === 'failed') {
    return run.mode === 'learn'
      ? { label: 'Belum berhasil', tone: 'warning', hint: run.message ?? 'Kalibrasi berhenti sebelum selesai.' }
      : { label: 'Uji gagal', tone: 'destructive', hint: run.message ?? 'Uji berhenti di langkah bertanda merah.' }
  }
  return newest ? { label: 'Nonaktif', tone: 'muted', hint: text.unused } : describeUncalibrated(flow.kind, lastJob)
}

function stepDescription(step: FlowRunStep): string | null {
  if (step.status === 'skipped') return step.message ? `Dilewati · ${step.message}` : 'Dilewati, tidak wajib'
  return step.message ?? null
}

/** `step` only tells the stepper which row is the active one, so finished rows keep their own state. */
const ACTIVE_ROW = 1

function FlowSteps({ steps, open }: { steps: readonly FlowRunStep[]; open: boolean }) {
  return (
    <Stepper
      role="list"
      aria-orientation={undefined}
      orientation="vertical"
      value={ACTIVE_ROW}
      indicators={{
        completed: <CheckIcon className="size-3.5" aria-label="Berhasil" />,
        failed: <TriangleAlertIcon className="size-3.5" aria-label="Gagal" />,
        loading: <Spinner className="size-3.5" aria-label="Sedang berjalan" />,
      }}
    >
      <StepperNav className="w-full">
        {steps.map((step, index) => {
          const running = open && step.status === 'running'
          const failed = step.status === 'failed'
          const description = stepDescription(step)
          return (
            <StepperItem
              key={step.id}
              role="listitem"
              step={running ? ACTIVE_ROW : ACTIVE_ROW + 1 + index}
              completed={step.status === 'ok' || step.status === 'skipped'}
              failed={failed}
              loading={running}
              className="relative items-start"
            >
              <div className={cn('flex w-full items-start gap-2.5', index < steps.length - 1 && 'pb-5')}>
                <StepperIndicator
                  className={cn(
                    'data-[state=completed]:bg-success data-[state=completed]:text-white data-[state=inactive]:border data-[state=inactive]:border-border',
                    step.status === 'skipped' && 'data-[state=completed]:bg-muted-foreground/60',
                  )}
                >
                  {index + 1}
                </StepperIndicator>
                <div className="mt-1 flex min-w-0 flex-1 flex-col gap-1.5">
                  <StepperTitle
                    className={cn(step.status === 'waiting' && 'text-muted-foreground', failed && 'text-destructive')}
                  >
                    {step.title}
                  </StepperTitle>
                  {description && (
                    <StepperDescription className="text-xs leading-4 break-words">{description}</StepperDescription>
                  )}
                </div>
              </div>
              {index < steps.length - 1 && (
                <StepperSeparator className="bg-border group-data-[state=completed]/step:bg-success absolute top-7 left-3 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
              )}
            </StepperItem>
          )
        })}
      </StepperNav>
    </Stepper>
  )
}

function FlowRunResult({ run }: { run: FlowRunView }) {
  const metrics = run.metrics ?? {}
  const keys = orderedMetricKeys(metrics)
  const screenshotLabel = run.status === 'passed' ? 'Layar terakhir sebelum Posting' : 'Layar HP saat berhenti'
  const screenshotUrl = run.screenshotKey ? `/api/mobile-upload/screenshots/${encodedMediaKey(run.screenshotKey)}` : null
  return (
    <>
      {keys.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            Terbaca{' '}
            {run.post?.link ? (
              <>
                dari{' '}
                <a
                  href={run.post.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-foreground underline underline-offset-2"
                >
                  {run.post.contentCode ?? 'postingan ini'}
                </a>
              </>
            ) : (
              'di HP'
            )}
          </span>
          {keys.map((key) => (
            <Badge key={key} variant="secondary" radius="full" className="tabular-nums">
              {metricLabel(key)} {(metrics[key as keyof typeof metrics] ?? 0).toLocaleString('id-ID')}
            </Badge>
          ))}
        </div>
      )}
      {screenshotUrl && (
        <a
          href={screenshotUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-fit flex-col gap-1.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-xs text-muted-foreground">
            {screenshotLabel}
            {!run.post?.link && run.post?.contentCode ? ` · ${run.post.contentCode}` : ''}
          </span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={screenshotUrl}
            alt={screenshotLabel}
            className="max-h-64 self-start rounded-lg border border-border object-contain"
          />
        </a>
      )}
    </>
  )
}

function versionNote(version: FlowVersionView): { label: string; tone: Tone } {
  if (version.broken) return { label: 'Rusak', tone: 'destructive' }
  if (version.status === 'active') return { label: 'Dipakai', tone: 'success' }
  return version.testedAt ? { label: 'Lolos uji', tone: 'muted' } : { label: 'Belum lolos uji', tone: 'muted' }
}

/** Follow a calibration step by step, and choose which version the website runs on its own. */
export function DeviceFlowPanel({
  deviceId,
  displayName,
  platform,
  platformLabel,
  kind,
  lastJob,
  live,
  onChanged,
}: {
  deviceId: string
  displayName: string
  platform: MobileMcpPlatform
  platformLabel: string
  kind: MobileFlowKind
  /** The last real job of this kind, shown while the phone has no flow of its own. */
  lastJob?: LastPhoneJob
  live: boolean
  onChanged: () => Promise<void> | void
}) {
  const [flow, setFlow] = useState<DeviceFlowView | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  /** Version waiting for a person's "yes", because its next run goes public. */
  const [confirming, setConfirming] = useState<FlowVersionView | null>(null)
  /** Run on screen when the command was copied; a different one means the agent has started. */
  const [awaiting, setAwaiting] = useState<{ previousRunId: string | null } | null>(null)
  /** False only when we know that no agent may use a phone; an unread answer changes nothing. */
  const [claudeConnected, setClaudeConnected] = useState<boolean | null>(null)
  const [connecting, setConnecting] = useState(false)

  const checkClaude = useCallback(() => {
    readPhoneAgentAccess().then(
      (access) => setClaudeConnected(access ? access.grants.length > 0 : null),
      () => undefined,
    )
  }, [])
  useEffect(checkClaude, [checkClaude])

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`${DEVICE_FLOWS_ENDPOINT}?deviceId=${encodeURIComponent(deviceId)}`, {
        cache: 'no-store',
      })
      const payload = (await response.json().catch(() => null)) as { flows?: DeviceFlowView[] } | null
      if (!response.ok || !Array.isArray(payload?.flows)) throw new Error()
      const next = payload.flows.find((item) => item.platform === platform && item.kind === kind) ?? null
      setFlow(next)
      setLoadFailed(false)
      setAwaiting((current) => (current && next?.run && next.run.id !== current.previousRunId ? null : current))
    } catch {
      setLoadFailed(true)
    }
  }, [deviceId, platform, kind])

  const pollMs = awaiting || isFlowRunOpen(flow?.run) ? OPEN_POLL_MS : IDLE_POLL_MS
  useEffect(() => {
    const initial = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), pollMs)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [refresh, pollMs])

  useEffect(() => {
    if (!awaiting) return
    const timer = setTimeout(() => setAwaiting(null), AWAIT_AGENT_MS)
    return () => clearTimeout(timer)
  }, [awaiting])

  if (!flow) {
    return (
      <SmoothAccordionItem value={kind} className="rounded-lg border-border bg-muted/15 px-3">
        <SmoothAccordionTrigger>
          <FlowHeading kind={kind} />
          <span className="shrink-0 text-xs leading-4 text-muted-foreground">
            {loadFailed ? 'Belum bisa dimuat' : 'Memuat…'}
          </span>
        </SmoothAccordionTrigger>
        <SmoothAccordionContent className="border-t border-border/50 pt-3 pb-3 text-xs text-muted-foreground">
          {loadFailed ? 'Status alur belum bisa dimuat. Dicoba lagi otomatis.' : 'Memuat status alur…'}
        </SmoothAccordionContent>
      </SmoothAccordionItem>
    )
  }

  const { run, versions } = flow
  const open = isFlowRunOpen(run)
  const active = activeFlowVersion(flow)
  const newest = versions[0] ?? null
  const summary = summarizeFlow(flow, awaiting !== null, lastJob)
  const readyToUse = newest?.status === 'draft' && newest.testedAt && !newest.broken ? newest : null
  const steps: readonly FlowRunStep[] =
    run?.steps ??
    (active ?? newest)?.steps.map((step) => ({ id: step.id, title: step.title, status: 'waiting' as const })) ??
    []

  const copyCommand = () => {
    copyWithToast(
      `Kalibrasi ${FLOW_TEXT[kind].title} ${platformLabel} di HP "${displayName}" (device ${deviceId}, platform ${platform}, kind ${kind}) lewat MCP livou-mobile. Mulai dengan livou_try_phone_flow, lalu ikuti petunjuk "next" di setiap hasilnya sampai lolos. Ceritakan kemajuannya dengan bahasa Indonesia sederhana.`,
      'Perintah untuk Claude',
    )
    setAwaiting({ previousRunId: run?.id ?? null })
  }

  const act = (action: 'test' | 'activate' | 'deactivate', version: FlowVersionView, done: string) =>
    send(`${action}:${version.id}`, { action, flowId: version.id }, done)

  const send = async (key: string, body: Record<string, string>, done: string) => {
    setBusy(key)
    try {
      const response = await fetch(DEVICE_FLOWS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) {
        toast.error(payload?.error ?? 'Alur belum bisa diubah. Coba lagi.')
        return
      }
      toast.success(done)
      await Promise.all([refresh(), onChanged()])
    } catch {
      toast.error('Alur belum bisa diubah. Coba lagi.')
    } finally {
      setBusy(null)
    }
  }

  const testVersion = (version: FlowVersionView) =>
    act('test', version, `Versi ${version.version} akan diuji di ${displayName}.`)
  const applyVersion = (version: FlowVersionView) =>
    act('activate', version, `Versi ${version.version} sekarang dipakai.`)
  // Uploads go public, so a person decides with the last screen in view.
  const requestVersion = (version: FlowVersionView) =>
    isUploadKind(kind) ? setConfirming(version) : void applyVersion(version)
  const retestTarget = readyToUse ?? newest

  return (
    <SmoothAccordionItem
      value={kind}
      className={cn(
        'rounded-lg px-3',
        summary.tone === 'destructive' ? 'border-destructive/40 bg-destructive/5' : 'border-border bg-muted/15',
      )}
    >
      <SmoothAccordionTrigger>
        <FlowHeading kind={kind} />
        <span className={cn('shrink-0 text-xs leading-4 font-medium', TONE_TEXT[summary.tone])}>{summary.label}</span>
      </SmoothAccordionTrigger>

      <SmoothAccordionContent className="flex flex-col gap-4 border-t border-border/50 pt-3 pb-3">
        <p className="text-xs leading-4 text-muted-foreground" aria-live="polite">
          {summary.hint}
        </p>

        {steps.length > 0 && <FlowSteps steps={steps} open={open} />}
        {run && <FlowRunResult run={run} />}

        {!open && (
          <div className="flex flex-wrap items-center gap-2">
            {readyToUse && (
              <Button size="sm" disabled={busy !== null} onClick={() => requestVersion(readyToUse)}>
                Pakai versi ini
              </Button>
            )}
            {versions.length === 0 && (
              <Button
                size="sm"
                disabled={!live || busy !== null}
                onClick={() =>
                  void send('try', { action: 'try', deviceId, platform, kind }, `${displayName} akan mencoba sendiri. Jangan sentuh HP-nya, kecuali untuk menjawab pertanyaan izin di layarnya.`)
                }
              >
                <PlayIcon data-icon="inline-start" aria-hidden="true" />
                Coba di HP ini
              </Button>
            )}
            <Button
              size="sm"
              variant={versions.length === 0 || readyToUse || (active && !active.broken) ? 'outline' : 'default'}
              disabled={!live}
              onClick={claudeConnected === false ? () => setConnecting(true) : copyCommand}
            >
              {claudeConnected === false ? (
                <LinkIcon data-icon="inline-start" aria-hidden="true" />
              ) : (
                <SparklesIcon data-icon="inline-start" aria-hidden="true" />
              )}
              {claudeConnected === false
                ? 'Hubungkan Claude'
                : awaiting
                  ? 'Salin lagi'
                  : versions.length > 0
                    ? 'Kalibrasi ulang'
                    : 'Kalibrasi dengan Claude'}
            </Button>
            {retestTarget && (
              <Button
                size="sm"
                variant="outline"
                disabled={!live || busy !== null}
                onClick={() => void testVersion(retestTarget)}
              >
                Uji lagi
              </Button>
            )}
          </div>
        )}
        {!open && live && claudeConnected === false && (
          <p className="text-xs leading-4 text-muted-foreground">
            Kalibrasi dikerjakan Claude, jadi hubungkan dulu. Setelah itu tombol ini menjadi Kalibrasi.
          </p>
        )}
        {!live && <p className="text-xs leading-4 text-muted-foreground">HP sedang offline. Sambungkan dulu ke PC kantor.</p>}

        {versions.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs leading-4 font-medium text-muted-foreground">Versi</span>
            <ul className="divide-y divide-border/60">
              {versions.map((version) => {
                const note = versionNote(version)
                return (
                  <li key={version.id} className="flex min-h-11 items-center gap-3 py-1.5">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm leading-5 font-medium">
                        Versi {version.version}
                        <span className={cn('ml-2 text-xs font-medium', TONE_TEXT[note.tone])}>{note.label}</span>
                      </span>
                      <span className="truncate text-xs leading-4 text-muted-foreground">
                        {formatWibStamp(version.createdAt)}
                        {version.note ? ` · ${version.note}` : ` · oleh ${version.createdBy}`}
                      </span>
                    </div>
                    {version.status === 'active' ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => void act('deactivate', version, `Versi ${version.version} dimatikan.`)}
                      >
                        Matikan
                      </Button>
                    ) : version.testedAt && !version.broken ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy !== null || open}
                        aria-label={`Pakai versi ${version.version}`}
                        onClick={() => requestVersion(version)}
                      >
                        Pakai
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={!live || busy !== null || open}
                        aria-label={`Uji versi ${version.version}`}
                        onClick={() => void testVersion(version)}
                      >
                        Uji
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </SmoothAccordionContent>

      <ConnectClaudeDialog
        open={connecting}
        onOpenChange={(next) => {
          setConnecting(next)
          if (!next) checkClaude()
        }}
      />
      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pakai versi {confirming?.version} untuk upload?</AlertDialogTitle>
            <AlertDialogDescription>
              Jadwal posting {platformLabel} berikutnya di {displayName} akan memakai langkah ini dan tayang ke
              publik. Pastikan isi layar terakhir sudah benar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) void applyVersion(confirming)
              }}
            >
              Pakai versi ini
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SmoothAccordionItem>
  )
}

function FlowHeading({ kind }: { kind: MobileFlowKind }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <span className="text-sm leading-5 font-medium text-foreground">{FLOW_TEXT[kind].title}</span>
      <span className="text-xs leading-4 text-muted-foreground">{FLOW_TEXT[kind].subtitle}</span>
    </div>
  )
}
