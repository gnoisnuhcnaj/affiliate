'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CheckIcon, Download, PartyPopper, RefreshCw, TriangleAlertIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PlatformLogoMark } from '@/components/accounts-shared-ui'
import {
  Stepper,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperSeparator,
  StepperTitle,
} from '@/components/reui/stepper'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import type {
  DeviceCheckMetaView,
  DeviceHealthTelemetryView,
  DevicePlatformStateView,
} from '@/lib/device-slot-types'
import { guessPhoneBrand, PHONE_BRANDS, type PhoneBrandGuide } from '@/lib/phone-brands'
import {
  describeSetup,
  isComputerOnline,
  phoneNeedsSetup,
  pickSetupPhone,
  type SetupComputer,
  type SetupPhone,
  type SetupStep,
  type SetupStepId,
} from '@/lib/phone-setup'
import { cn } from '@/lib/utils'

const CONNECTIONS_ENDPOINT = '/api/internal-inventory/connections'
const SLOTS_ENDPOINT = '/api/internal-inventory/device-slots'
export const INSTALLER_URL = `${CONNECTIONS_ENDPOINT}?download=windows`
const POLL_MS = 3000

const PLATFORM_LABELS = { tiktok: 'TikTok', shopee: 'Shopee', instagram: 'Instagram', facebook: 'Facebook' } as const
type GuidePlatform = keyof typeof PLATFORM_LABELS

interface SetupSnapshot {
  computers: (SetupComputer & { phones: SetupPhone[] })[]
  installerAvailable: boolean
}

interface ConnectionsPayload {
  installerVersion?: string | null
  connections?: (SetupComputer & {
    revokedAt: string | null
    devices: Pick<SetupPhone, 'id' | 'name' | 'state' | 'lastSeenAt'>[]
  })[]
}

interface SlotsPayload {
  deviceHealthByDevice?: Record<string, DeviceHealthTelemetryView>
  deviceCheckMetaByDevice?: Record<string, DeviceCheckMetaView>
  platformStatesByDevice?: Record<string, DevicePlatformStateView[]>
}

async function readSnapshot(): Promise<SetupSnapshot> {
  const [connections, slots] = await Promise.all([
    fetch(CONNECTIONS_ENDPOINT, { cache: 'no-store' }),
    fetch(SLOTS_ENDPOINT, { cache: 'no-store' }),
  ])
  if (!connections.ok) throw new Error()
  const { connections: list = [], installerVersion } = (await connections.json()) as ConnectionsPayload
  const details = slots.ok ? ((await slots.json()) as SlotsPayload) : {}
  return {
    installerAvailable: Boolean(installerVersion),
    computers: list
      .filter((computer) => !computer.revokedAt)
      .map(({ devices, ...computer }) => ({
        ...computer,
        phones: devices.map((phone) => ({
          ...phone,
          health: details.deviceHealthByDevice?.[phone.id],
          checkMeta: details.deviceCheckMetaByDevice?.[phone.id],
          platformStates: details.platformStatesByDevice?.[phone.id] ?? [],
        })),
      })),
  }
}

const STEP_TITLES: Record<SetupStepId, string> = {
  computer: 'Hubungkan PC',
  plug: 'Colok HP ke PC',
  allow: 'Izinkan PC ini di HP',
  screen: 'Matikan kunci layar',
  control: 'Uji gerak HP',
  accounts: 'Login aplikasi',
}

/** Same trick as the calibration steps: the number only decides which row is the active one. */
const ACTIVE_ROW = 1

function Hint({ children, problem = false }: { children: ReactNode; problem?: boolean }) {
  return (
    <p className={cn('text-sm leading-5', problem ? 'text-destructive' : 'text-muted-foreground')}>{children}</p>
  )
}

/**
 * Takes someone from "nothing installed" to a phone that works, one thing at a time. It watches
 * the PC and the phone, so every step ticks itself off and nobody has to press "next".
 */
export function PhoneSetupGuide({
  computerId = null,
  phoneId = null,
  onFinish,
}: {
  /** The PC being connected; otherwise the first one that is online. */
  computerId?: string | null
  phoneId?: string | null
  onFinish: () => void
}) {
  const [snapshot, setSnapshot] = useState<SetupSnapshot | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [failed, setFailed] = useState(false)
  const [chosenBrand, setBrandId] = useState<string | null>(null)
  const [askedAt, setAskedAt] = useState<number | null>(null)
  /** Phones that are done. Opened to add another one, that includes those already working. */
  const [finishedIds, setFinishedIds] = useState<ReadonlySet<string> | null>(null)

  const refresh = useCallback(async () => {
    try {
      const next = await readSnapshot()
      const working = computerId
        ? []
        : next.computers.flatMap((item) => item.phones).filter((item) => !phoneNeedsSetup(item))
      setSnapshot(next)
      setFinishedIds((ids) => ids ?? new Set(working.map((item) => item.id)))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setNow(Date.now())
    }
  }, [computerId])
  useEffect(() => {
    const initial = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [refresh])

  const computer = useMemo(() => {
    const computers = snapshot?.computers ?? []
    if (computerId) return computers.find((item) => item.id === computerId) ?? null
    if (phoneId) return computers.find((item) => item.phones.some((phone) => phone.id === phoneId)) ?? null
    return computers.find((item) => isComputerOnline(item, now)) ?? computers.find((item) => item.paired) ?? null
  }, [snapshot, computerId, phoneId, now])
  const phone = pickSetupPhone(computer?.phones ?? [], now, {
    phoneId,
    finishedIds: finishedIds ?? undefined,
  })
  const { steps, ready } = describeSetup(computer, phone, now)
  const brand = PHONE_BRANDS.find((item) => item.id === chosenBrand) ?? guessPhoneBrand(phone?.name)
  const checkedAt = Date.parse(phone?.checkMeta?.accountsCheckedAt ?? '')
  const checking = askedAt !== null && !(checkedAt > askedAt)

  const checkAgain = useCallback(async (deviceId: string) => {
    setAskedAt(Date.now())
    try {
      const response = await fetch(SLOTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'queue_device_check', deviceId }),
      })
      if (!response.ok) throw new Error()
    } catch {
      setAskedAt(null)
      toast.error('Pengecekan belum bisa dimulai. Coba lagi.')
    }
  }, [])
  const onCheck = () => {
    if (phone) void checkAgain(phone.id)
  }

  if (snapshot === null) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        {failed ? 'Status belum bisa dimuat. Dicoba lagi otomatis.' : <><Spinner /> Memeriksa PC dan HP…</>}
      </div>
    )
  }

  if (ready && phone) {
    return (
      <div className="flex flex-col items-center gap-5 py-4 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-success/10 text-success">
          <PartyPopper className="size-7" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-semibold tracking-tight">{phone.name} siap dipakai</h3>
          <Hint>HP ini sudah dicoba digerakkan dari PC dan berhasil. Anda bisa mulai menjadwalkan konten.</Hint>
        </div>
        <PlatformList phone={phone} />
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <Button size="lg" onClick={onFinish}>
            Selesai
          </Button>
          <Button size="lg" variant="outline" onClick={() => setFinishedIds((ids) => new Set(ids).add(phone.id))}>
            Siapkan HP lain
          </Button>
        </div>
      </div>
    )
  }

  const renderBody = (step: SetupStep): ReactNode => {
    switch (step.id) {
      case 'computer':
        if (step.problem) {
          return (
            <Hint problem>
              {computer?.name} belum menjawab. Pastikan PC menyala dan aplikasi Affiliate Phone Connector terbuka.
            </Hint>
          )
        }
        if (computer) return <Waiting>Disetujui. Menunggu aplikasi di PC menyelesaikan koneksi…</Waiting>
        return (
          <>
            <Hint>
              Pasang aplikasinya di PC Windows, lalu buka. Browser akan terbuka sendiri dan Anda tinggal menekan
              Hubungkan.
            </Hint>
            {snapshot.installerAvailable ? (
              <Button asChild className="w-fit">
                <a href={INSTALLER_URL}>
                  <Download data-icon="inline-start" aria-hidden="true" />
                  Unduh untuk Windows
                </a>
              </Button>
            ) : (
              <Hint>File pemasangan sedang disiapkan. Coba lagi nanti.</Hint>
            )}
          </>
        )
      case 'plug':
        return (
          <>
            <BrandPicker value={brand.id} onChange={setBrandId} />
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-5 marker:text-muted-foreground">
              <li>Di HP, buka {brand.unlock}.</li>
              <li>Buka {brand.enable}.</li>
              {brand.extra && <li>{brand.extra}</li>}
              <li>Colok HP ke PC dengan kabel data.</li>
            </ol>
            <Waiting>Menunggu HP terbaca di PC…</Waiting>
            <Hint>Belum terbaca? Coba kabel atau colokan USB lain. Ada kabel yang hanya untuk mengisi daya.</Hint>
          </>
        )
      case 'allow':
        return (
          <>
            <Hint>
              Di layar HP muncul pertanyaan <b className="font-medium text-foreground">Izinkan debugging USB?</b>{' '}
              Centang <b className="font-medium text-foreground">Selalu izinkan</b>, lalu tekan{' '}
              <b className="font-medium text-foreground">Izinkan</b>.
            </Hint>
            <Waiting>Menunggu izin di HP…</Waiting>
            <Hint>Tidak muncul? Buka kunci layar HP, lalu cabut dan colok lagi kabelnya.</Hint>
          </>
        )
      case 'screen':
        return step.problem ? (
          <>
            <Hint problem>Layar HP masih terkunci, jadi jadwal posting tidak bisa berjalan.</Hint>
            <Hint>
              Buka Pengaturan → Layar kunci → Jenis kunci layar, lalu pilih Tidak ada atau Geser. Pakai HP khusus kerja,
              bukan HP pribadi.
            </Hint>
          </>
        ) : (
          <Waiting>Memeriksa layar HP…</Waiting>
        )
      case 'control':
        return <ControlBody step={step} phone={phone} brand={brand} onBrand={setBrandId} checking={checking} onCheck={onCheck} />
      case 'accounts':
        return (
          <>
            <Hint>HP sudah bisa digerakkan. Login minimal satu aplikasi di HP, lalu tekan Cek lagi.</Hint>
            {phone && <PlatformList phone={phone} />}
            <CheckButton checking={checking} onCheck={onCheck} />
          </>
        )
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {failed && <Hint problem>Status belum bisa diperbarui. Dicoba lagi otomatis.</Hint>}
      <Stepper
        role="list"
        aria-orientation={undefined}
        orientation="vertical"
        value={ACTIVE_ROW}
        indicators={{
          completed: <CheckIcon className="size-3.5" aria-label="Selesai" />,
          failed: <TriangleAlertIcon className="size-3.5" aria-label="Perlu dibereskan" />,
        }}
      >
        <StepperNav className="w-full">
          {steps.map((step, index) => {
            const current = step.status === 'current'
            const last = index === steps.length - 1
            return (
              <StepperItem
                key={step.id}
                role="listitem"
                aria-current={current ? 'step' : undefined}
                step={current ? ACTIVE_ROW : ACTIVE_ROW + 1 + index}
                completed={step.status === 'done'}
                failed={step.problem === true}
                className="relative items-start"
              >
                <div className={cn('flex w-full items-start gap-3', !last && 'pb-6')}>
                  <StepperIndicator className="data-[state=completed]:bg-success data-[state=completed]:text-white data-[state=inactive]:border data-[state=inactive]:border-border">
                    {index + 1}
                  </StepperIndicator>
                  <div className="mt-1 flex min-w-0 flex-1 flex-col gap-3">
                    <StepperTitle className={cn(step.status === 'waiting' && 'text-muted-foreground')}>
                      {STEP_TITLES[step.id]}
                      {step.status === 'done' && step.id === 'computer' && computer && (
                        <span className="ml-2 font-normal text-muted-foreground">{computer.name}</span>
                      )}
                      {step.status === 'done' && step.id === 'allow' && phone && (
                        <span className="ml-2 font-normal text-muted-foreground">{phone.name}</span>
                      )}
                    </StepperTitle>
                    {current && renderBody(step)}
                  </div>
                </div>
                {!last && (
                  <StepperSeparator className="bg-border group-data-[state=completed]/step:bg-success absolute top-7 left-3 m-0 -translate-x-1/2 group-data-[orientation=vertical]/stepper-nav:h-[calc(100%-2rem)]" />
                )}
              </StepperItem>
            )
          })}
        </StepperNav>
      </Stepper>
    </div>
  )
}

function Waiting({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm leading-5" role="status">
      <Spinner className="size-4 shrink-0" aria-hidden="true" role={undefined} aria-label={undefined} />
      {children}
    </p>
  )
}

function BrandPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full sm:w-64" aria-label="Merek HP">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PHONE_BRANDS.map((item) => (
          <SelectItem key={item.id} value={item.id}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function CheckButton({ checking, onCheck }: { checking: boolean; onCheck: () => void }) {
  return (
    <Button type="button" variant="outline" className="w-fit" disabled={checking} onClick={onCheck}>
      <RefreshCw data-icon="inline-start" className={cn(checking && 'animate-spin')} aria-hidden="true" />
      {checking ? 'Mengecek HP…' : 'Cek lagi'}
    </Button>
  )
}

function ControlBody({
  step,
  phone,
  brand,
  onBrand,
  checking,
  onCheck,
}: {
  step: SetupStep
  phone: SetupPhone | null
  brand: PhoneBrandGuide
  onBrand: (value: string) => void
  checking: boolean
  onCheck: () => void
}) {
  if (step.problem && !checking) {
    return (
      <>
        <Hint problem>HP terbaca, tapi belum bisa digerakkan dari PC.</Hint>
        <BrandPicker value={brand.id} onChange={onBrand} />
        <Hint>{brand.extra ?? 'Buka kunci layar HP, tutup jendela yang menghalangi, lalu cek lagi.'}</Hint>
        <CheckButton checking={checking} onCheck={onCheck} />
      </>
    )
  }
  const noApps = !!phone && phone.platformStates.length > 0 && phone.platformStates.every((state) => state.loginState === 'app_missing')
  if (noApps && !checking) {
    return (
      <>
        <Hint>Belum ada aplikasi yang bisa dicoba. Pasang dan login minimal satu di HP, lalu cek lagi.</Hint>
        <PlatformList phone={phone} />
        <CheckButton checking={checking} onCheck={onCheck} />
      </>
    )
  }
  return (
    <>
      <Waiting>PC sedang membuka aplikasi di HP dan membaca layarnya…</Waiting>
      <Hint>Jangan sentuh HP dulu. Layarnya akan bergerak sendiri selama beberapa menit.</Hint>
    </>
  )
}

function PlatformList({ phone }: { phone: SetupPhone }) {
  return (
    <ul className="w-full divide-y divide-border/60 rounded-xl border bg-card text-left">
      {(Object.keys(PLATFORM_LABELS) as GuidePlatform[]).map((platform) => {
        const state = phone.platformStates.find((item) => item.platform === platform)
        const signedIn = state?.loginState === 'logged_in'
        return (
          <li key={platform} className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm">
            <PlatformLogoMark platform={platform} size="sm" className="rounded-full" />
            <span>{PLATFORM_LABELS[platform]}</span>
            <span className={cn('ml-auto truncate', signedIn ? 'text-success' : 'text-muted-foreground')}>
              {signedIn
                ? (state.activeHandle ?? 'Sudah login')
                : state?.loginState === 'app_missing'
                  ? 'Belum terpasang'
                  : state?.loginState === 'logged_out'
                    ? 'Belum login'
                    : 'Belum dicek'}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
