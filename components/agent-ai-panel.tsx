'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Tabs as MotionTabs,
  TabsList as MotionTabsList,
  TabsTrigger as MotionTabsTrigger,
} from '@/components/motion/tabs'
import { ConnectClaudeDialog, ConnectClaudeIntro } from '@/components/connect-claude-guide'
import { NewActionButton } from '@/components/new-action-button'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  AGENT_DURATION_OPTIONS,
  WEBSITE_PERMISSION_MODULES,
  hasAnyAgentPermission,
  summarizeDevicePermissions,
  summarizeWebsitePermissions,
  type AgentAiProfileView,
  type AgentDurationValue,
  type AgentPermissionSet,
  type WebsiteModuleAccess,
  type WebsiteModuleKey,
} from '@/lib/agent-ai-contract'
import { isNeverExpiringAgentTimestamp } from '@/lib/agent-auth/durations'
import { isDeviceSlotLive } from '@/lib/device-slot-types'
import { cn } from '@/lib/utils'
import {
  AgentBrandTile,
  ConnectedSyncText,
  PhoneBrandTile,
  formatRelativeSyncedLabel,
  getPhoneBrand,
  inferAgentClientKind,
  type AgentClientKind,
} from './accounts-shared-ui'
import type { AgentGrantRow } from './agent-grant-list'

const PROFILES_ENDPOINT = '/api/agent-ai/profiles'
const NATIVE_AUTH_ENDPOINT = '/api/agent-mcp/native/auth/current'
const CONNECTIONS_ENDPOINT = '/api/internal-inventory/connections'
const PREFS_ENDPOINT = '/api/internal-inventory/preferences'

interface AvailablePhoneItem {
  id: string
  rawName: string
  displayName: string
  online: boolean
}

type UnifiedAgentItem =
  | { kind: 'profile'; profile: AgentAiProfileView }
  | { kind: 'oauth'; grant: AgentGrantRow }

const expiryFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
})

function formatOAuthDurationLabel(expiresAt: string): string {
  if (isNeverExpiringAgentTimestamp(expiresAt)) return 'Selamanya'
  const parsed = Date.parse(expiresAt)
  if (!Number.isFinite(parsed)) return expiresAt
  return `Sampai ${expiryFormatter.format(new Date(parsed))} WIB`
}

export function AgentAiPanel() {
  const [profiles, setProfiles] = useState<AgentAiProfileView[]>([])
  const [oauthGrants, setOauthGrants] = useState<AgentGrantRow[]>([])
  const [canGiveWebsiteData, setCanGiveWebsiteData] = useState(false)
  const [availablePhones, setAvailablePhones] = useState<AvailablePhoneItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)
  const [mutating, setMutating] = useState(false)

  const load = useCallback(async () => {
    try {
      const [profilesRes, nativeRes, connRes, prefsRes] = await Promise.all([
        fetch(PROFILES_ENDPOINT, { cache: 'no-store' }).catch(() => null),
        fetch(NATIVE_AUTH_ENDPOINT, { cache: 'no-store' }).catch(() => null),
        fetch(CONNECTIONS_ENDPOINT, { cache: 'no-store' }).catch(() => null),
        fetch(PREFS_ENDPOINT, { cache: 'no-store' }).catch(() => null),
      ])

      if (profilesRes?.ok) {
        const json = (await profilesRes.json().catch(() => null)) as {
          profiles?: AgentAiProfileView[]
        } | null
        setProfiles(Array.isArray(json?.profiles) ? json.profiles : [])
      }

      if (nativeRes?.ok) {
        const json = (await nativeRes.json().catch(() => null)) as {
          grants?: AgentGrantRow[]
          mayGiveWebsiteData?: boolean
        } | null
        setOauthGrants(Array.isArray(json?.grants) ? json.grants : [])
        setCanGiveWebsiteData(json?.mayGiveWebsiteData === true)
      }

      let deviceAliases: Record<string, string> = {}
      let hiddenSet = new Set<string>()
      if (prefsRes?.ok) {
        const prefJson = (await prefsRes.json().catch(() => null)) as {
          prefs?: {
            deviceAliases?: Record<string, string>
            hiddenDeviceIds?: string[]
          }
        } | null
        deviceAliases = prefJson?.prefs?.deviceAliases ?? {}
        hiddenSet = new Set(prefJson?.prefs?.hiddenDeviceIds ?? [])
      }

      if (connRes?.ok) {
        const connJson = (await connRes.json().catch(() => null)) as {
          connections?: Array<{
            revokedAt: string | null
            devices: Array<{
              id: string
              name: string
              state: string
              lastSeenAt: string | null
            }>
          }>
        } | null
        const now = Date.now()
        const phones: AvailablePhoneItem[] = []
        for (const conn of connJson?.connections ?? []) {
          if (conn.revokedAt) continue
          for (const d of conn.devices) {
            if (hiddenSet.has(d.id)) continue
            phones.push({
              id: d.id,
              rawName: d.name,
              displayName: deviceAliases[d.id]?.trim() || d.name,
              online: isDeviceSlotLive(
                { deviceState: d.state, deviceLastSeenAt: d.lastSeenAt },
                now,
              ),
            })
          }
        }
        phones.sort((a, b) => Number(b.online) - Number(a.online))
        setAvailablePhones(phones)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const updateProfile = async (
    id: string,
    patch: { permissions?: AgentPermissionSet; durationValue?: AgentDurationValue },
  ) => {
    const prevProfiles = profiles
    setProfiles((curr) =>
      curr.map((p) => {
        if (p.id !== id) return p
        const nextDur = patch.durationValue ?? p.durationValue
        const durOpt = AGENT_DURATION_OPTIONS.find((o) => o.value === nextDur)
        return {
          ...p,
          permissions: patch.permissions ?? p.permissions,
          durationValue: nextDur,
          durationLabel: durOpt?.label ?? p.durationLabel,
        }
      }),
    )

    try {
      const res = await fetch(PROFILES_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          id,
          ...patch,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        profile?: AgentAiProfileView
        error?: string
      } | null
      if (!res.ok || !json?.profile) {
        setProfiles(prevProfiles)
        toast.error(json?.error ?? 'Gagal memperbarui hak akses Agent.')
        return
      }
      setProfiles((curr) => curr.map((p) => (p.id === id ? json.profile! : p)))
      toast.success('Hak akses Agent diperbarui.')
    } catch {
      setProfiles(prevProfiles)
      toast.error('Gagal memperbarui hak akses Agent.')
    }
  }

  const revokeProfile = async (id: string): Promise<boolean> => {
    setMutating(true)
    try {
      const res = await fetch(PROFILES_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke', id }),
      })
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null
        toast.error(json?.error ?? 'Gagal mencabut akses Agent.')
        return false
      }
      setProfiles((curr) => curr.filter((p) => p.id !== id))
      toast.success('Akses Agent dicabut.')
      return true
    } catch {
      toast.error('Gagal mencabut akses Agent.')
      return false
    } finally {
      setMutating(false)
    }
  }

  const setWebsiteData = async (delegationId: string, allowed: boolean) => {
    const show = (value: boolean) =>
      setOauthGrants((curr) => curr.map((g) => (g.id === delegationId ? { ...g, websiteData: value } : g)))
    show(allowed)
    setMutating(true)
    try {
      const res = await fetch(NATIVE_AUTH_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'website_access', delegationId, allowed }),
      })
      if (!res.ok) throw new Error()
    } catch {
      show(!allowed)
      toast.error('Izin data website belum berubah. Coba lagi.')
    } finally {
      setMutating(false)
    }
  }

  const revokeOauthGrant = async (delegationId: string): Promise<boolean> => {
    setMutating(true)
    try {
      const res = await fetch(NATIVE_AUTH_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke', delegationId }),
      })
      if (!res.ok) {
        toast.error('Akses Agent belum dicabut. Coba lagi.')
        return false
      }
      setOauthGrants((curr) => curr.filter((g) => g.id !== delegationId))
      toast.success('Akses sesi Agent dicabut.')
      return true
    } catch {
      toast.error('Akses Agent belum dicabut. Coba lagi.')
      return false
    } finally {
      setMutating(false)
    }
  }

  const unifiedItems: UnifiedAgentItem[] = [
    ...profiles.map((profile): UnifiedAgentItem => ({ kind: 'profile', profile })),
    ...oauthGrants.map((grant): UnifiedAgentItem => ({ kind: 'oauth', grant })),
  ]

  const selectedItem =
    selectedItemKey !== null
      ? unifiedItems.find((item) =>
          item.kind === 'profile'
            ? `profile:${item.profile.id}` === selectedItemKey
            : `oauth:${item.grant.id}` === selectedItemKey,
        ) ?? null
      : null

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Clean right-aligned top action bar — zero extra headings or paragraphs */}
      {unifiedItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <NewActionButton size="sm" onClick={() => setConnectOpen(true)}>
            + Hubungkan Agent
          </NewActionButton>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] gap-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : unifiedItems.length === 0 ? (
        <ConnectClaudeIntro onConnect={() => setConnectOpen(true)} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] gap-4">
          {unifiedItems.map((item, idx) => {
            if (item.kind === 'profile') {
              const { profile } = item
              const webSummary = summarizeWebsitePermissions(profile.permissions)
              const devSummary = summarizeDevicePermissions(profile.permissions, availablePhones)
              const titleLabel = profile.label
                ? `${profile.clientName} · ${profile.label}`
                : profile.clientName

              return (
                <AgentCardShell
                  key={`profile:${profile.id}`}
                  clientKind={profile.clientKind}
                  titleLabel={titleLabel}
                  syncLabel={formatRelativeSyncedLabel(profile.updatedAt)}
                  stagger={idx}
                  webSummary={webSummary}
                  devSummary={devSummary}
                  durationLabel={profile.durationLabel}
                  onSelect={() => setSelectedItemKey(`profile:${profile.id}`)}
                />
              )
            }

            return (
              <PhoneAgentCard
                key={`oauth:${item.grant.id}`}
                grant={item.grant}
                canGiveWebsiteData={canGiveWebsiteData}
                busy={mutating}
                onWebsiteData={(allowed) => void setWebsiteData(item.grant.id, allowed)}
                onRevoke={() => revokeOauthGrant(item.grant.id)}
              />
            )
          })}
        </div>
      )}

      {/* Right-Side Sheet for Connected Agent — NEVER displays connection URL */}
      <Sheet
        open={selectedItem !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedItemKey(null)
        }}
      >
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          {selectedItem?.kind === 'profile' && (
            <ProfileGrantSheetBody
              profile={selectedItem.profile}
              availablePhones={availablePhones}
              busy={mutating}
              onUpdate={(patch) => void updateProfile(selectedItem.profile.id, patch)}
              onRevoke={async () => {
                const ok = await revokeProfile(selectedItem.profile.id)
                if (ok) setSelectedItemKey(null)
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      <ConnectClaudeDialog
        open={connectOpen}
        onOpenChange={(next) => {
          setConnectOpen(next)
          if (!next) void load()
        }}
      />
    </div>
  )
}

function AgentCardShell({
  clientKind,
  titleLabel,
  syncLabel,
  stagger,
  webSummary,
  devSummary,
  durationLabel,
  onSelect,
}: {
  clientKind: AgentClientKind
  titleLabel: string
  syncLabel: string
  stagger: number
  webSummary: { label: string; tone: 'success' | 'info' | 'muted' }
  devSummary: { label: string; tone: 'success' | 'info' | 'muted' }
  durationLabel: string
  onSelect: () => void
}) {
  return (
    <Card
      role="button"
      tabIndex={0}
      aria-label={`Pengaturan Agent ${titleLabel}`}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      className="group min-w-0 cursor-pointer gap-0 bg-card py-0 transition-[border-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-primary/40 active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <AgentBrandTile clientKind={clientKind} size="sm" />
          <div className="flex min-w-0 flex-col gap-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="truncate text-sm leading-5 font-semibold text-foreground">
                {titleLabel}
              </CardTitle>
              <span
                aria-hidden="true"
                className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
              />
              <ConnectedSyncText syncLabel={syncLabel} stagger={stagger} align="start" />
            </div>
            <CardDescription className="truncate text-xs leading-4">Agent AI</CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-2 px-4 pb-4">
        <div className="flex min-h-9 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/35 px-3 py-2">
          <span className="truncate text-xs leading-4 font-medium text-muted-foreground">
            Data Website
          </span>
          <span
            className={cn(
              'shrink-0 text-xs leading-4 font-medium',
              webSummary.tone === 'success'
                ? 'text-success'
                : webSummary.tone === 'info'
                  ? 'text-info'
                  : 'text-muted-foreground',
            )}
          >
            {webSummary.label}
          </span>
        </div>

        <div className="flex min-h-9 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/35 px-3 py-2">
          <span className="truncate text-xs leading-4 font-medium text-muted-foreground">
            Computer &amp; Mobile Phone
          </span>
          <span
            className={cn(
              'truncate text-xs leading-4 font-medium',
              devSummary.tone === 'success'
                ? 'text-success'
                : devSummary.tone === 'info'
                  ? 'text-info'
                  : 'text-muted-foreground',
            )}
          >
            {devSummary.label}
          </span>
        </div>

        <div className="flex min-h-9 min-w-0 items-center justify-between gap-3 rounded-full border border-border/60 bg-muted/35 px-3 py-2">
          <span className="truncate text-xs leading-4 font-medium text-muted-foreground">
            Masa Berlaku
          </span>
          <span className="shrink-0 text-xs leading-4 font-medium text-foreground tabular-nums">
            {durationLabel}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}

function AgentPermissionsEditor({
  permissions,
  durationValue,
  availablePhones,
  onPermissionsChange,
  onDurationChange,
}: {
  permissions: AgentPermissionSet
  durationValue: AgentDurationValue
  availablePhones: readonly AvailablePhoneItem[]
  onPermissionsChange: (next: AgentPermissionSet) => void
  onDurationChange: (nextDuration: AgentDurationValue) => void
}) {
  const activeWebCount = WEBSITE_PERMISSION_MODULES.filter(
    (mod) => permissions.websiteModules[mod.key] !== 'off',
  ).length

  const anyDeviceAccess =
    permissions.devices.readStatus ||
    permissions.devices.controlScreen ||
    permissions.devices.autoCalibrate

  const setModuleAccess = (key: WebsiteModuleKey, nextAccess: WebsiteModuleAccess) => {
    if (key === 'overview') {
      onPermissionsChange({
        ...permissions,
        websiteModules: {
          ...permissions.websiteModules,
          overview: nextAccess === 'off' ? 'off' : 'read',
        },
      })
      return
    }
    onPermissionsChange({
      ...permissions,
      websiteModules: {
        ...permissions.websiteModules,
        [key]: nextAccess,
      },
    })
  }

  const setDeviceFlag = (
    field: 'readStatus' | 'controlScreen' | 'autoCalibrate',
    enabled: boolean,
  ) => {
    const nextDevices = { ...permissions.devices, [field]: enabled }
    if ((field === 'controlScreen' || field === 'autoCalibrate') && enabled) {
      nextDevices.readStatus = true
    }
    if (field === 'readStatus' && !enabled) {
      nextDevices.controlScreen = false
      nextDevices.autoCalibrate = false
    }
    if (
      (nextDevices.readStatus || nextDevices.controlScreen || nextDevices.autoCalibrate) &&
      nextDevices.scope === 'selected' &&
      nextDevices.allowedDeviceIds.length === 0 &&
      availablePhones.length > 0
    ) {
      nextDevices.allowedDeviceIds = [availablePhones[0].id]
    }
    onPermissionsChange({
      ...permissions,
      devices: nextDevices,
    })
  }

  const setDeviceScope = (nextScope: 'all' | 'selected') => {
    onPermissionsChange({
      ...permissions,
      devices: {
        ...permissions.devices,
        scope: nextScope,
        allowedDeviceIds:
          nextScope === 'selected' && permissions.devices.allowedDeviceIds.length === 0
            ? availablePhones.slice(0, 1).map((d) => d.id)
            : permissions.devices.allowedDeviceIds,
      },
    })
  }

  const togglePhoneAllowed = (deviceId: string, enabled: boolean) => {
    const current = new Set(permissions.devices.allowedDeviceIds)
    if (enabled) {
      current.add(deviceId)
    } else {
      current.delete(deviceId)
    }
    onPermissionsChange({
      ...permissions,
      devices: {
        ...permissions.devices,
        scope: 'selected',
        allowedDeviceIds: [...current],
      },
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pr-4">
          <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">Data Website</h4>
          <span className="text-xs leading-4 text-muted-foreground tabular-nums">
            {activeWebCount} dari {WEBSITE_PERMISSION_MODULES.length} aktif
          </span>
        </div>

        <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
          {WEBSITE_PERMISSION_MODULES.map((mod) => {
            const current = permissions.websiteModules[mod.key]
            return (
              <div
                key={mod.key}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0">
                  <span className="text-sm leading-5 font-medium text-foreground">{mod.label}</span>
                  <span className="text-xs leading-4 text-muted-foreground">{mod.hint}</span>
                </div>

                {mod.readOnlyOnly ? (
                  <Switch
                    aria-label={`Akses ${mod.label}`}
                    checked={current !== 'off'}
                    onCheckedChange={(checked) =>
                      setModuleAccess(mod.key, checked ? 'read' : 'off')
                    }
                  />
                ) : (
                  <MotionTabs
                    variant="pill"
                    value={current}
                    onValueChange={(next) =>
                      setModuleAccess(mod.key, next as WebsiteModuleAccess)
                    }
                    className="shrink-0"
                  >
                    <MotionTabsList
                      aria-label={`Level akses ${mod.label}`}
                      className="border border-border/60 bg-muted/45"
                    >
                      <MotionTabsTrigger value="off" className="px-3 py-1 text-xs leading-4">
                        Off
                      </MotionTabsTrigger>
                      <MotionTabsTrigger value="read" className="px-3 py-1 text-xs leading-4">
                        Baca
                      </MotionTabsTrigger>
                      <MotionTabsTrigger value="write" className="px-3 py-1 text-xs leading-4">
                        Baca &amp; Isi
                      </MotionTabsTrigger>
                    </MotionTabsList>
                  </MotionTabs>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">
          Computer &amp; Mobile Phone
        </h4>

        <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0">
              <span className="text-sm leading-5 font-medium text-foreground">
                Baca Status Perangkat
              </span>
              <span className="text-xs leading-4 text-muted-foreground">
                Lihat status Connected Computer, Mobile Phone &amp; akun Combo.
              </span>
            </div>
            <Switch
              aria-label="Baca Status Perangkat"
              checked={permissions.devices.readStatus}
              onCheckedChange={(v) => setDeviceFlag('readStatus', v)}
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0">
              <span className="text-sm leading-5 font-medium text-foreground">
                Gerakkan Layar Mobile Phone
              </span>
              <span className="text-xs leading-4 text-muted-foreground">
                Buka aplikasi, scroll, ketuk layar, dan jalankan tugas di HP.
              </span>
            </div>
            <Switch
              aria-label="Gerakkan Layar Mobile Phone"
              checked={permissions.devices.controlScreen}
              onCheckedChange={(v) => setDeviceFlag('controlScreen', v)}
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0">
              <span className="text-sm leading-5 font-medium text-foreground">
                Kalibrasi Tombol Otomatis
              </span>
              <span className="text-xs leading-4 text-muted-foreground">
                Simpan perbaikan patokan tombol aplikasi yang error tanpa redeploy.
              </span>
            </div>
            <Switch
              aria-label="Kalibrasi Tombol Otomatis"
              checked={permissions.devices.autoCalibrate}
              onCheckedChange={(v) => setDeviceFlag('autoCalibrate', v)}
            />
          </div>

          {anyDeviceAccess && (
            <div className="flex flex-col gap-3 bg-muted/15 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0">
                  <span className="text-sm leading-5 font-medium text-foreground">
                    Perangkat yang Diizinkan
                  </span>
                  <span className="text-xs leading-4 text-muted-foreground">
                    Batasi ke seluruh Mobile Phone atau perangkat tertentu saja.
                  </span>
                </div>

                <MotionTabs
                  variant="pill"
                  value={permissions.devices.scope}
                  onValueChange={(next) => setDeviceScope(next as 'all' | 'selected')}
                  className="shrink-0"
                >
                  <MotionTabsList
                    aria-label="Cakupan perangkat"
                    className="border border-border/60 bg-muted/45"
                  >
                    <MotionTabsTrigger value="all" className="px-3 py-1 text-xs leading-4">
                      Semua HP
                    </MotionTabsTrigger>
                    <MotionTabsTrigger value="selected" className="px-3 py-1 text-xs leading-4">
                      Pilih HP
                    </MotionTabsTrigger>
                  </MotionTabsList>
                </MotionTabs>
              </div>

              {permissions.devices.scope === 'selected' && (
                <div className="divide-y overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70">
                  {availablePhones.length === 0 ? (
                    <p className="px-3 py-3 text-xs leading-4 text-muted-foreground">
                      Belum ada Mobile Phone terdaftar di tab Devices.
                    </p>
                  ) : (
                    availablePhones.map((d) => {
                      const checked = permissions.devices.allowedDeviceIds.includes(d.id)
                      return (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-3 px-3 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <PhoneBrandTile
                              brand={getPhoneBrand(`${d.rawName} ${d.displayName}`)}
                              online={d.online}
                              size="xs"
                            />
                            <span className="truncate text-sm leading-5 font-medium text-foreground">
                              {d.displayName}
                            </span>
                            <span
                              className={cn(
                                'shrink-0 text-xs leading-4 font-medium',
                                d.online ? 'text-success' : 'text-destructive',
                              )}
                            >
                              · {d.online ? 'Connected' : 'Not connected'}
                            </span>
                          </div>
                          <Switch
                            aria-label={`Izinkan ${d.displayName}`}
                            checked={checked}
                            onCheckedChange={(v) => togglePhoneAllowed(d.id, v)}
                          />
                        </div>
                      )
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h4 className="px-4 text-sm leading-5 font-medium text-muted-foreground">Masa Berlaku</h4>
        <div className="flex items-center justify-between gap-4 rounded-[1.625rem] border bg-card dark:bg-muted/70 px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0">
            <span className="text-sm leading-5 font-medium text-foreground">
              Durasi Izin Akses
            </span>
            <span className="text-xs leading-4 text-muted-foreground">
              Koneksi otomatis berakhir saat masa berlaku habis.
            </span>
          </div>
          <Select
            value={durationValue}
            onValueChange={(v) => onDurationChange(v as AgentDurationValue)}
          >
            <SelectTrigger aria-label="Durasi Izin Akses" className="h-9 w-40 shrink-0 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AGENT_DURATION_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>
    </div>
  )
}

function ProfileGrantSheetBody({
  profile,
  availablePhones,
  busy,
  onUpdate,
  onRevoke,
}: {
  profile: AgentAiProfileView
  availablePhones: readonly AvailablePhoneItem[]
  busy: boolean
  onUpdate: (patch: { permissions?: AgentPermissionSet; durationValue?: AgentDurationValue }) => void
  onRevoke: () => Promise<void>
}) {
  const [revokeOpen, setRevokeOpen] = useState(false)

  const handlePermissionsChange = (nextPermissions: AgentPermissionSet) => {
    if (!hasAnyAgentPermission(nextPermissions)) {
      toast.error('Aktifkan minimal satu izin akses atau cabut akses Agent di bawah.')
      return
    }
    const anyDev =
      nextPermissions.devices.readStatus ||
      nextPermissions.devices.controlScreen ||
      nextPermissions.devices.autoCalibrate
    if (
      anyDev &&
      nextPermissions.devices.scope === 'selected' &&
      nextPermissions.devices.allowedDeviceIds.length === 0 &&
      availablePhones.length > 0
    ) {
      toast.error('Pilih minimal 1 Mobile Phone atau matikan akses perangkat.')
      return
    }
    onUpdate({ permissions: nextPermissions })
  }

  return (
    <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6 px-5 pb-5">
      <SheetHeader className="-mx-5 -mb-3 flex-row items-center justify-start gap-3">
        <div className="sr-only">
          <SheetTitle>{profile.clientName}</SheetTitle>
          <SheetDescription>
            Pengaturan batas hak akses Data Website, Computer &amp; Mobile Phone, serta masa
            berlaku Agent AI.
          </SheetDescription>
        </div>
        <AgentBrandTile clientKind={profile.clientKind} size="default" />
        <div className="flex min-w-0 flex-col gap-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg leading-6 font-semibold tracking-tight text-foreground">
              {profile.label ? `${profile.clientName} · ${profile.label}` : profile.clientName}
            </h3>
            <span
              aria-hidden="true"
              className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
            />
            <ConnectedSyncText
              syncLabel={formatRelativeSyncedLabel(profile.updatedAt)}
              align="start"
            />
          </div>
          <p className="text-sm leading-5 text-muted-foreground">Agent AI</p>
        </div>
      </SheetHeader>

      <AgentPermissionsEditor
        permissions={profile.permissions}
        durationValue={profile.durationValue}
        availablePhones={availablePhones}
        onPermissionsChange={handlePermissionsChange}
        onDurationChange={(next) => onUpdate({ durationValue: next })}
      />

      <div className="mt-auto pt-4">
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          className="h-12 w-full rounded-full text-base sm:text-[15px]"
          onClick={() => setRevokeOpen(true)}
        >
          Cabut Akses
        </Button>
      </div>

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut akses {profile.clientName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Token koneksi ini akan langsung dimatikan dari server website Affiliate dan tidak bisa
              dipakai lagi untuk membaca data maupun mengontrol perangkat.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => {
                void onRevoke().then(() => setRevokeOpen(false))
              }}
            >
              {busy ? 'Mencabut…' : 'Cabut Akses'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** One connected agent with everything about it in place: no second panel to open. */
function PhoneAgentCard({
  grant,
  canGiveWebsiteData,
  busy,
  onWebsiteData,
  onRevoke,
}: {
  grant: AgentGrantRow
  canGiveWebsiteData: boolean
  busy: boolean
  onWebsiteData: (allowed: boolean) => void
  onRevoke: () => Promise<boolean>
}) {
  const [revokeOpen, setRevokeOpen] = useState(false)
  const phones = grant.allPhones
    ? 'Semua HP, termasuk yang ditambahkan nanti'
    : grant.deviceNames.length > 0 ? grant.deviceNames.join(', ') : 'Tidak ada HP'
  return (
    <Card className="min-w-0 gap-0 rounded-3xl py-0">
      <CardHeader className="flex flex-row items-center gap-4 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border bg-background">
          <AgentBrandTile clientKind={inferAgentClientKind(grant.clientName)} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <CardTitle className="truncate text-base leading-6 font-semibold">{grant.clientName}</CardTitle>
          <CardDescription className="text-success">Terhubung</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 px-5 pt-2 pb-5 sm:px-6 sm:pb-6">
        <SettingRow title="Menggerakkan HP" hint={phones}>
          <span className="text-sm text-muted-foreground">Selalu aktif</span>
        </SettingRow>
        <SettingRow title="Data website" hint="Membaca konten, produk, akun, dan hasil unggahan.">
          <Switch
            aria-label={`Data website untuk ${grant.clientName}`}
            checked={grant.websiteData === true}
            disabled={busy || !canGiveWebsiteData}
            onCheckedChange={onWebsiteData}
          />
        </SettingRow>
        <SettingRow title="Masa berlaku" hint={formatOAuthDurationLabel(grant.expiresAt)}>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setRevokeOpen(true)}>
            Cabut akses
          </Button>
        </SettingRow>
      </CardContent>

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut akses {grant.clientName}?</AlertDialogTitle>
            <AlertDialogDescription>
              {grant.clientName} langsung tidak bisa memakai HP dan data website lagi. Anda bisa menghubungkannya kembali
              kapan saja.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => void onRevoke().then((done) => done && setRevokeOpen(false))}
            >
              {busy ? 'Mencabut…' : 'Cabut akses'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

function SettingRow({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm leading-5 font-medium">{title}</span>
        <span className="text-sm leading-5 text-muted-foreground">{hint}</span>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
