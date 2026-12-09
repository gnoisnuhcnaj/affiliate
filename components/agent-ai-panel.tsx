'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import {
  Tabs as MotionTabs,
  TabsList as MotionTabsList,
  TabsTrigger as MotionTabsTrigger,
} from '@/components/motion/tabs'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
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
  AGENT_CLIENT_KINDS,
  AGENT_CLIENT_LABELS,
  AGENT_DURATION_OPTIONS,
  WEBSITE_PERMISSION_MODULES,
  createDefaultAgentPermissions,
  formatAgentConnectionSnippet,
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
  copyWithToast,
  formatRelativeSyncedLabel,
  getPhoneBrand,
  inferAgentClientKind,
  showSyncedPhaseNow,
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
  const [nativeMcpUrl, setNativeMcpUrl] = useState<string | null>(null)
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
          mcpUrl?: string
        } | null
        setOauthGrants(Array.isArray(json?.grants) ? json.grants : [])
        setNativeMcpUrl(typeof json?.mcpUrl === 'string' ? json.mcpUrl : null)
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

  const createProfile = async (input: {
    clientKind: AgentClientKind
    label: string
    permissions: AgentPermissionSet
    durationValue: AgentDurationValue
  }): Promise<{ profile: AgentAiProfileView; connectionUrl: string } | null> => {
    setMutating(true)
    try {
      const res = await fetch(PROFILES_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          ...input,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        profile?: AgentAiProfileView
        connectionUrl?: string
        error?: string
      } | null
      if (!res.ok || !json?.profile || !json?.connectionUrl) {
        toast.error(json?.error ?? 'Gagal membuat koneksi Agent AI.')
        return null
      }
      setProfiles((prev) => [json.profile!, ...prev])
      showSyncedPhaseNow()
      return { profile: json.profile, connectionUrl: json.connectionUrl }
    } catch {
      toast.error('Gagal membuat koneksi Agent AI.')
      return null
    } finally {
      setMutating(false)
    }
  }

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

  const revokeOauthGrant = async (delegationId: string): Promise<boolean> => {
    setMutating(true)
    try {
      const res = await fetch(NATIVE_AUTH_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke', delegationId }),
      })
      if (!res.ok) {
        toast.error('Gagal mencabut sesi OAuth Agent.')
        return false
      }
      setOauthGrants((curr) => curr.filter((g) => g.id !== delegationId))
      toast.success('Akses sesi Agent dicabut.')
      return true
    } catch {
      toast.error('Gagal mencabut sesi OAuth Agent.')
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
      <div className="flex flex-wrap items-center justify-end gap-2">
        <NewActionButton size="sm" onClick={() => setConnectOpen(true)}>
          + Hubungkan Agent
        </NewActionButton>
      </div>

      {loading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] gap-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : unifiedItems.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed bg-card/50 py-10 text-xs leading-4 text-muted-foreground">
          <Sparkles className="size-4" aria-hidden="true" />
          <span>Belum ada Agent AI yang terhubung.</span>
        </div>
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

            const { grant } = item
            const clientKind = inferAgentClientKind(grant.clientName)
            const devTone = grant.scope === 'devices:control' ? 'success' : 'info'
            const devAction =
              grant.scope === 'devices:control' ? 'Gerak & Kalibrasi' : 'Baca Status'
            const devScope =
              grant.deviceNames.length === 1
                ? grant.deviceNames[0]
                : grant.deviceNames.length > 1
                  ? `${grant.deviceNames.length} HP`
                  : 'Semua HP'

            return (
              <AgentCardShell
                key={`oauth:${grant.id}`}
                clientKind={clientKind}
                titleLabel={grant.clientName}
                syncLabel="Synced"
                stagger={idx}
                webSummary={{ label: 'OAuth Perangkat', tone: 'muted' }}
                devSummary={{ label: `${devAction} · ${devScope}`, tone: devTone }}
                durationLabel={formatOAuthDurationLabel(grant.expiresAt)}
                onSelect={() => setSelectedItemKey(`oauth:${grant.id}`)}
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
          className="flex w-full flex-col gap-0 overflow-y-auto p-6 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>
              {selectedItem?.kind === 'profile'
                ? selectedItem.profile.clientName
                : (selectedItem?.grant.clientName ?? 'Detail Agent AI')}
            </SheetTitle>
            <SheetDescription>
              Pengaturan batas hak akses Data Website, Computer &amp; Mobile Phone, serta masa
              berlaku Agent AI.
            </SheetDescription>
          </SheetHeader>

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

          {selectedItem?.kind === 'oauth' && (
            <OauthGrantSheetBody
              grant={selectedItem.grant}
              busy={mutating}
              onRevoke={async () => {
                const ok = await revokeOauthGrant(selectedItem.grant.id)
                if (ok) setSelectedItemKey(null)
              }}
            />
          )}
        </SheetContent>
      </Sheet>

      {/* + Hubungkan Agent Dialog — the ONLY place where connection URL/command is revealed */}
      <ConnectAgentDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        availablePhones={availablePhones}
        nativeMcpUrl={nativeMcpUrl}
        busy={mutating}
        onCreate={createProfile}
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
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm leading-5 font-medium text-foreground">Data Website</h4>
          <span className="text-xs leading-4 text-muted-foreground tabular-nums">
            {activeWebCount} dari {WEBSITE_PERMISSION_MODULES.length} aktif
          </span>
        </div>

        <div className="divide-y overflow-hidden rounded-xl border bg-card">
          {WEBSITE_PERMISSION_MODULES.map((mod) => {
            const current = permissions.websiteModules[mod.key]
            return (
              <div
                key={mod.key}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0">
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
        <h4 className="text-sm leading-5 font-medium text-foreground">
          Computer &amp; Mobile Phone
        </h4>

        <div className="divide-y overflow-hidden rounded-xl border bg-card">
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
                <div className="divide-y overflow-hidden rounded-xl border bg-card">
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
        <h4 className="text-sm leading-5 font-medium text-foreground">Masa Berlaku</h4>
        <div className="flex items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3">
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
    <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6">
      <div className="flex min-w-0 items-center gap-3 pr-8">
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
      </div>

      <AgentPermissionsEditor
        permissions={profile.permissions}
        durationValue={profile.durationValue}
        availablePhones={availablePhones}
        onPermissionsChange={handlePermissionsChange}
        onDurationChange={(next) => onUpdate({ durationValue: next })}
      />

      <div className="mt-auto border-t border-border/60 pt-4">
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          className="h-10 w-full rounded-xl"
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

function OauthGrantSheetBody({
  grant,
  busy,
  onRevoke,
}: {
  grant: AgentGrantRow
  busy: boolean
  onRevoke: () => Promise<void>
}) {
  const [revokeOpen, setRevokeOpen] = useState(false)
  const clientKind = inferAgentClientKind(grant.clientName)

  return (
    <div className="flex w-full min-w-0 grow shrink-0 flex-col gap-6">
      <div className="flex min-w-0 items-center gap-3 pr-8">
        <AgentBrandTile clientKind={clientKind} size="default" />
        <div className="flex min-w-0 flex-col gap-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg leading-6 font-semibold tracking-tight text-foreground">
              {grant.clientName}
            </h3>
            <span
              aria-hidden="true"
              className="size-1 shrink-0 rounded-full bg-muted-foreground/40"
            />
            <ConnectedSyncText syncLabel="Synced" align="start" />
          </div>
          <p className="text-sm leading-5 text-muted-foreground">Agent AI · Sesi OAuth</p>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h4 className="text-sm leading-5 font-medium text-foreground">
          Ringkasan Izin Sesi OAuth
        </h4>
        <div className="divide-y overflow-hidden rounded-xl border bg-card text-sm leading-5">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-muted-foreground">Hak Perangkat</span>
            <span className="font-medium text-foreground">
              {grant.scope === 'devices:control' ? 'Gerakkan Layar & Kalibrasi' : 'Baca Status'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-muted-foreground">Mobile Phone Diizinkan</span>
            <span className="font-medium text-foreground">
              {grant.deviceNames.length > 0 ? grant.deviceNames.join(', ') : 'Semua HP'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-muted-foreground">Masa Berlaku</span>
            <span className="font-medium text-foreground tabular-nums">
              {formatOAuthDurationLabel(grant.expiresAt)}
            </span>
          </div>
        </div>
      </section>

      <div className="mt-auto border-t border-border/60 pt-4">
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          className="h-10 w-full rounded-xl"
          onClick={() => setRevokeOpen(true)}
        >
          Cabut Akses
        </Button>
      </div>

      <AlertDialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cabut akses {grant.clientName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Sesi OAuth perangkat untuk {grant.clientName} akan langsung dihentikan dari server.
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

function ConnectAgentDialog({
  open,
  onOpenChange,
  availablePhones,
  nativeMcpUrl,
  busy,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  availablePhones: readonly AvailablePhoneItem[]
  nativeMcpUrl: string | null
  busy: boolean
  onCreate: (input: {
    clientKind: AgentClientKind
    label: string
    permissions: AgentPermissionSet
    durationValue: AgentDurationValue
  }) => Promise<{ profile: AgentAiProfileView; connectionUrl: string } | null>
}) {
  const [clientKind, setClientKind] = useState<AgentClientKind>('antigravity')
  const [label, setLabel] = useState('')
  const [permissions, setPermissions] = useState<AgentPermissionSet>(() =>
    createDefaultAgentPermissions(),
  )
  const [duration, setDuration] = useState<AgentDurationValue>('30d')
  const [attempted, setAttempted] = useState(false)
  const [createdResult, setCreatedResult] = useState<{
    profile: AgentAiProfileView
    connectionUrl: string
  } | null>(null)

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !busy) {
      setAttempted(false)
      setCreatedResult(null)
    }
    if (!busy) onOpenChange(nextOpen)
  }

  const anyDevice =
    permissions.devices.readStatus ||
    permissions.devices.controlScreen ||
    permissions.devices.autoCalibrate
  const noPermissionChosen = !hasAnyAgentPermission(permissions)
  const noSelectedPhone =
    anyDevice &&
    permissions.devices.scope === 'selected' &&
    permissions.devices.allowedDeviceIds.length === 0 &&
    availablePhones.length > 0

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    if (noPermissionChosen || noSelectedPhone) return

    const created = await onCreate({
      clientKind,
      label: label.trim(),
      permissions,
      durationValue: duration,
    })
    if (!created) return

    const snippet = formatAgentConnectionSnippet(created.profile.clientKind, created.connectionUrl)
    copyWithToast(snippet, `Koneksi ${created.profile.clientName}`)
    setCreatedResult(created)
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="max-h-[90vh] min-w-0 overflow-y-auto p-6 sm:max-w-xl">
        {createdResult ? (
          <div className="flex min-w-0 flex-col gap-5">
            <DialogHeader className="gap-1 text-left">
              <DialogTitle className="text-lg leading-7 font-semibold tracking-tight">
                Koneksi {createdResult.profile.clientName} Siap Dipakai
              </DialogTitle>
              <DialogDescription className="text-sm leading-5">
                Salin alamat/perintah di bawah sekarang — URL koneksi ini hanya ditampilkan satu
                kali di dialog ini demi keamanan.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-2 rounded-xl border border-success/30 bg-success/5 p-4">
              <span className="text-xs leading-4 font-semibold text-foreground">
                Ringkasan Hak Akses Aktif
              </span>
              <div className="flex flex-wrap items-center gap-2 text-xs leading-4 text-muted-foreground">
                <span className="font-medium text-foreground">
                  {summarizeWebsitePermissions(createdResult.profile.permissions).label}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-foreground">
                  {
                    summarizeDevicePermissions(
                      createdResult.profile.permissions,
                      availablePhones,
                    ).label
                  }
                </span>
                <span aria-hidden="true">·</span>
                <span>Masa berlaku: {createdResult.profile.durationLabel}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs leading-4 font-medium text-foreground">
                {createdResult.profile.clientKind === 'antigravity'
                  ? 'URL Server MCP Data Website (Antigravity)'
                  : `Perintah Terminal (${createdResult.profile.clientName})`}
              </span>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  aria-label="Alamat atau perintah koneksi Agent"
                  value={formatAgentConnectionSnippet(
                    createdResult.profile.clientKind,
                    createdResult.connectionUrl,
                  )}
                  className="min-w-0 flex-1 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() =>
                    copyWithToast(
                      formatAgentConnectionSnippet(
                        createdResult.profile.clientKind,
                        createdResult.connectionUrl,
                      ),
                      `Koneksi ${createdResult.profile.clientName}`,
                    )
                  }
                >
                  <Copy aria-hidden="true" />
                  Salin
                </Button>
              </div>
            </div>

            {nativeMcpUrl &&
              (createdResult.profile.permissions.devices.controlScreen ||
                createdResult.profile.permissions.devices.autoCalibrate) && (
                <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
                  <span className="text-xs leading-4 font-medium text-foreground">
                    URL Remote MCP Layar Mobile Phone (OAuth)
                  </span>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      aria-label="Alamat Remote MCP Mobile Phone"
                      value={nativeMcpUrl}
                      className="min-w-0 flex-1 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => copyWithToast(nativeMcpUrl, 'URL Remote MCP Mobile Phone')}
                    >
                      <Copy aria-hidden="true" />
                      Salin
                    </Button>
                  </div>
                </div>
              )}

            <div className="flex justify-end pt-1">
              <Button type="button" size="sm" onClick={() => handleDialogOpenChange(false)}>
                Selesai
              </Button>
            </div>
          </div>
        ) : (
          <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex min-w-0 flex-col gap-5">
            <DialogHeader className="gap-1 text-left">
              <DialogTitle className="text-lg leading-7 font-semibold tracking-tight">
                Hubungkan Agent AI
              </DialogTitle>
              <DialogDescription className="text-sm leading-5">
                Pilih modul website, izin perangkat, dan masa berlaku sebelum membuat URL koneksi
                Agent.
              </DialogDescription>
            </DialogHeader>

            <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field className="gap-2">
                <FieldLabel htmlFor="agent-client-select">Aplikasi Agent</FieldLabel>
                <Select
                  value={clientKind}
                  onValueChange={(v) => setClientKind(v as AgentClientKind)}
                >
                  <SelectTrigger id="agent-client-select" className="h-10 w-full text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AGENT_CLIENT_KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {AGENT_CLIENT_LABELS[kind]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field className="gap-2">
                <FieldLabel htmlFor="agent-label-input">Keterangan (Opsional)</FieldLabel>
                <Input
                  id="agent-label-input"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Contoh: Riset Produk"
                  className="h-10 text-sm"
                />
              </Field>
            </FieldGroup>

            <AgentPermissionsEditor
              permissions={permissions}
              durationValue={duration}
              availablePhones={availablePhones}
              onPermissionsChange={setPermissions}
              onDurationChange={setDuration}
            />

            {attempted && noPermissionChosen && (
              <FieldError>
                Aktifkan minimal satu akses Data Website atau Computer &amp; Mobile Phone.
              </FieldError>
            )}
            {attempted && noSelectedPhone && (
              <FieldError>Pilih minimal 1 Mobile Phone yang diizinkan.</FieldError>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => handleDialogOpenChange(false)}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                <Check aria-hidden="true" />
                {busy ? 'Membuat…' : 'Buat & Salin Koneksi Agent'}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
