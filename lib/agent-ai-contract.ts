import { z } from 'zod'
import type { AgentClientKind } from '@/components/accounts-shared-ui'

export const AGENT_CLIENT_KINDS = ['antigravity', 'claude', 'codex'] as const
export const agentClientKindSchema = z.enum(AGENT_CLIENT_KINDS)

export const AGENT_CLIENT_LABELS: Record<AgentClientKind, string> = {
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  codex: 'Codex',
}

export const WEBSITE_ACCESS_LEVELS = ['off', 'read', 'write'] as const
export type WebsiteModuleAccess = (typeof WEBSITE_ACCESS_LEVELS)[number]
export const websiteModuleAccessSchema = z.enum(WEBSITE_ACCESS_LEVELS)

export const WEBSITE_MODULE_KEYS = [
  'overview',
  'content',
  'brand_product',
  'uploaded',
  'auto_comment',
  'hunting',
  'creator_space',
  'account',
] as const
export type WebsiteModuleKey = (typeof WEBSITE_MODULE_KEYS)[number]

export interface WebsitePermissionModuleMeta {
  key: WebsiteModuleKey
  label: string
  hint: string
  readOnlyOnly?: boolean
}

export const WEBSITE_PERMISSION_MODULES: readonly WebsitePermissionModuleMeta[] = [
  {
    key: 'overview',
    label: 'Overview',
    hint: 'Ringkasan metrik performa & statistik tracker harian.',
    readOnlyOnly: true,
  },
  {
    key: 'content',
    label: 'Content',
    hint: 'Library foto, carousel, reel & template caption.',
  },
  {
    key: 'brand_product',
    label: 'Brand & Product',
    hint: 'Katalog produk brand beserta link affiliate efektif.',
  },
  {
    key: 'uploaded',
    label: 'Uploaded',
    hint: 'Data unggahan lintas platform & rekonsiliasi metrik.',
  },
  {
    key: 'auto_comment',
    label: 'Auto Comment',
    hint: 'Antrean task komentar Threads & laporan hasil sebaran.',
  },
  {
    key: 'hunting',
    label: 'Viral Hunting',
    hint: 'Daftar postingan ramai & setor hasil hunting baru.',
  },
  {
    key: 'creator_space',
    label: 'Creator Space',
    hint: 'Kiriman konten creator, review & profil kolaborasi.',
  },
  {
    key: 'account',
    label: 'Account',
    hint: 'Status akun terdaftar & kesiapan saluran publikasi.',
  },
]

export const agentPermissionSetSchema = z.strictObject({
  websiteModules: z.strictObject({
    overview: z.enum(['off', 'read']).default('read'),
    content: websiteModuleAccessSchema.default('read'),
    brand_product: websiteModuleAccessSchema.default('read'),
    uploaded: websiteModuleAccessSchema.default('read'),
    auto_comment: websiteModuleAccessSchema.default('off'),
    hunting: websiteModuleAccessSchema.default('off'),
    creator_space: websiteModuleAccessSchema.default('off'),
    account: websiteModuleAccessSchema.default('read'),
  }),
  devices: z.strictObject({
    readStatus: z.boolean().default(true),
    controlScreen: z.boolean().default(false),
    autoCalibrate: z.boolean().default(false),
    scope: z.enum(['all', 'selected']).default('all'),
    allowedDeviceIds: z.array(z.string().max(100)).max(64).default([]),
  }),
})

export type AgentPermissionSet = z.infer<typeof agentPermissionSetSchema>

export const AGENT_DURATION_VALUES = ['24h', '7d', '30d', '90d', 'never'] as const
export type AgentDurationValue = (typeof AGENT_DURATION_VALUES)[number]
export const agentDurationValueSchema = z.enum(AGENT_DURATION_VALUES)

export const AGENT_DURATION_OPTIONS: ReadonlyArray<{
  value: AgentDurationValue
  label: string
  durationMs: number | null
}> = [
  { value: '24h', label: '24 jam', durationMs: 24 * 60 * 60 * 1000 },
  { value: '7d', label: '7 hari', durationMs: 7 * 24 * 60 * 60 * 1000 },
  { value: '30d', label: '30 hari', durationMs: 30 * 24 * 60 * 60 * 1000 },
  { value: '90d', label: '90 hari', durationMs: 90 * 24 * 60 * 60 * 1000 },
  { value: 'never', label: 'Selamanya', durationMs: null },
]

export function getAgentDurationLabel(value: AgentDurationValue): string {
  return AGENT_DURATION_OPTIONS.find((opt) => opt.value === value)?.label ?? '30 hari'
}

export function createDefaultAgentPermissions(): AgentPermissionSet {
  return {
    websiteModules: {
      overview: 'read',
      content: 'read',
      brand_product: 'read',
      uploaded: 'read',
      auto_comment: 'off',
      hunting: 'off',
      creator_space: 'off',
      account: 'read',
    },
    devices: {
      readStatus: true,
      controlScreen: false,
      autoCalibrate: false,
      scope: 'all',
      allowedDeviceIds: [],
    },
  }
}

export function hasAnyAgentPermission(perms: AgentPermissionSet): boolean {
  const anyWeb = WEBSITE_PERMISSION_MODULES.some((m) => perms.websiteModules[m.key] !== 'off')
  const anyDevice =
    perms.devices.readStatus || perms.devices.controlScreen || perms.devices.autoCalibrate
  return anyWeb || anyDevice
}

export function summarizeWebsitePermissions(perms: AgentPermissionSet): {
  label: string
  tone: 'success' | 'info' | 'muted'
} {
  const entries = WEBSITE_PERMISSION_MODULES.map((m) => perms.websiteModules[m.key])
  const activeCount = entries.filter((v) => v !== 'off').length
  const writeCount = entries.filter((v) => v === 'write').length
  const totalWritable = WEBSITE_PERMISSION_MODULES.filter((m) => !m.readOnlyOnly).length

  if (activeCount === 0) {
    return { label: 'Tidak diizinkan', tone: 'muted' }
  }
  if (activeCount === WEBSITE_PERMISSION_MODULES.length && writeCount === totalWritable) {
    return { label: 'Semua Modul · Baca & Isi', tone: 'success' }
  }
  if (writeCount > 0) {
    return { label: `${activeCount} Modul · Baca & Isi`, tone: 'success' }
  }
  if (activeCount === WEBSITE_PERMISSION_MODULES.length) {
    return { label: 'Semua Modul · Hanya Baca', tone: 'info' }
  }
  return { label: `${activeCount} Modul · Hanya Baca`, tone: 'info' }
}

export function summarizeDevicePermissions(
  perms: AgentPermissionSet,
  devices: ReadonlyArray<{ id: string; displayName: string }>,
): {
  label: string
  tone: 'success' | 'info' | 'muted'
} {
  const { readStatus, controlScreen, autoCalibrate, scope, allowedDeviceIds } = perms.devices
  if (!readStatus && !controlScreen && !autoCalibrate) {
    return { label: 'Tidak diizinkan', tone: 'muted' }
  }

  const actionLabel =
    controlScreen && autoCalibrate
      ? 'Gerak & Kalibrasi'
      : controlScreen
        ? 'Gerakkan Layar'
        : autoCalibrate
          ? 'Kalibrasi'
          : 'Baca Status'

  const matched = devices.filter((d) => allowedDeviceIds.includes(d.id))
  const scopeLabel =
    scope === 'all'
      ? 'Semua HP'
      : matched.length === 1
        ? matched[0].displayName
        : matched.length > 1
          ? `${matched.length} HP`
          : 'HP Terpilih'

  return {
    label: `${actionLabel} · ${scopeLabel}`,
    tone: controlScreen || autoCalibrate ? 'success' : 'info',
  }
}

export function formatAgentConnectionSnippet(
  clientKind: AgentClientKind,
  connectionUrl: string,
): string {
  switch (clientKind) {
    case 'antigravity':
      return connectionUrl
    case 'claude':
      return `claude mcp add --transport http affiliate ${connectionUrl}`
    case 'codex':
      return `codex mcp add affiliate --url ${connectionUrl}`
  }
}

export interface AgentAiProfileView {
  id: string
  clientKind: AgentClientKind
  clientName: string
  label: string
  permissions: AgentPermissionSet
  durationValue: AgentDurationValue
  durationLabel: string
  expiresAt: string | null
  createdAt: string
  updatedAt: string
}
