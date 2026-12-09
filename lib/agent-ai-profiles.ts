import 'server-only'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'
import {
  AGENT_CLIENT_LABELS,
  AGENT_DURATION_OPTIONS,
  agentClientKindSchema,
  agentDurationValueSchema,
  agentPermissionSetSchema,
  getAgentDurationLabel,
  hasAnyAgentPermission,
  type AgentAiProfileView,
  type AgentDurationValue,
  type AgentPermissionSet,
} from './agent-ai-contract'
import { dispatchTool, MCP_TOOLS } from './mcp-tools'

export const FOUNDER_AGENT_PROFILES_SETTING_KEY = 'founder_agent_ai_profiles_v1'

const storedAgentProfileSchema = z.strictObject({
  id: z.string().min(1).max(64),
  clientKind: agentClientKindSchema,
  label: z.string().max(80).default(''),
  permissions: agentPermissionSetSchema,
  durationValue: agentDurationValueSchema,
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  revokedAt: z.string().nullable().default(null),
  tokenHash: z.string().length(64),
})

type StoredAgentProfile = z.infer<typeof storedAgentProfileSchema>

const storedAgentProfilesEnvelopeSchema = z.strictObject({
  version: z.literal(1).default(1),
  profiles: z.array(storedAgentProfileSchema).max(200).default([]),
})

function hashAgentToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex')
}

function computeExpiresAt(durationValue: AgentDurationValue, nowMs: number): string | null {
  const opt = AGENT_DURATION_OPTIONS.find((o) => o.value === durationValue)
  if (!opt || opt.durationMs === null) return null
  return new Date(nowMs + opt.durationMs).toISOString()
}

function isProfileActive(profile: StoredAgentProfile, nowMs = Date.now()): boolean {
  if (profile.revokedAt) return false
  if (!profile.expiresAt) return true
  const expMs = Date.parse(profile.expiresAt)
  return Number.isFinite(expMs) && expMs > nowMs
}

function toProfileView(profile: StoredAgentProfile): AgentAiProfileView {
  return {
    id: profile.id,
    clientKind: profile.clientKind,
    clientName: AGENT_CLIENT_LABELS[profile.clientKind],
    label: profile.label,
    permissions: profile.permissions,
    durationValue: profile.durationValue,
    durationLabel: getAgentDurationLabel(profile.durationValue),
    expiresAt: profile.expiresAt,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  }
}

async function readStoredProfiles(db: DbConnection): Promise<StoredAgentProfile[]> {
  const rows = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, FOUNDER_AGENT_PROFILES_SETTING_KEY))
    .limit(1)
  const raw = rows[0]?.value
  if (!raw) return []
  try {
    const parsed = storedAgentProfilesEnvelopeSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data.profiles : []
  } catch {
    return []
  }
}

async function writeStoredProfiles(
  db: DbConnection,
  profiles: StoredAgentProfile[],
): Promise<void> {
  const nowIso = new Date().toISOString()
  const payload = storedAgentProfilesEnvelopeSchema.parse({
    version: 1,
    profiles,
  })
  const serialized = JSON.stringify(payload)
  await db
    .insert(appSettings)
    .values({
      key: FOUNDER_AGENT_PROFILES_SETTING_KEY,
      value: serialized,
      updatedAt: nowIso,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        value: serialized,
        updatedAt: nowIso,
      },
    })
}

export async function listActiveAgentAiProfiles(
  db: DbConnection,
  nowMs = Date.now(),
): Promise<AgentAiProfileView[]> {
  const all = await readStoredProfiles(db)
  return all
    .filter((p) => isProfileActive(p, nowMs))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map(toProfileView)
}

export const agentAiProfileMutationSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    clientKind: agentClientKindSchema,
    label: z.string().trim().max(80).default(''),
    permissions: agentPermissionSetSchema,
    durationValue: agentDurationValueSchema,
  }),
  z.strictObject({
    action: z.literal('update'),
    id: z.string().trim().min(1).max(64),
    permissions: agentPermissionSetSchema.optional(),
    durationValue: agentDurationValueSchema.optional(),
    label: z.string().trim().max(80).optional(),
  }),
  z.strictObject({
    action: z.literal('revoke'),
    id: z.string().trim().min(1).max(64),
  }),
])

export async function createAgentAiProfile(
  db: DbConnection,
  input: {
    clientKind: StoredAgentProfile['clientKind']
    label: string
    permissions: AgentPermissionSet
    durationValue: AgentDurationValue
  },
  origin: string,
  nowMs = Date.now(),
): Promise<{ profile: AgentAiProfileView; connectionUrl: string }> {
  if (!hasAnyAgentPermission(input.permissions)) {
    throw new Error('Pilih minimal satu hak akses Agent.')
  }
  const prefix =
    input.clientKind === 'antigravity'
      ? 'ag'
      : input.clientKind === 'claude'
        ? 'cc'
        : 'cx'
  const rawToken = `${prefix}_${randomBytes(24).toString('base64url')}`
  const tokenHash = hashAgentToken(rawToken)
  const nowIso = new Date(nowMs).toISOString()

  const created: StoredAgentProfile = {
    id: nanoid(),
    clientKind: input.clientKind,
    label: input.label.trim(),
    permissions: input.permissions,
    durationValue: input.durationValue,
    expiresAt: computeExpiresAt(input.durationValue, nowMs),
    createdAt: nowIso,
    updatedAt: nowIso,
    revokedAt: null,
    tokenHash,
  }

  const current = await readStoredProfiles(db)
  const activeKept = current.filter((p) => isProfileActive(p, nowMs)).slice(0, 199)
  await writeStoredProfiles(db, [created, ...activeKept])

  return {
    profile: toProfileView(created),
    connectionUrl: `${origin.replace(/\/+$/, '')}/api/mcp/s/${rawToken}`,
  }
}

export async function updateAgentAiProfile(
  db: DbConnection,
  input: {
    id: string
    permissions?: AgentPermissionSet
    durationValue?: AgentDurationValue
    label?: string
  },
  nowMs = Date.now(),
): Promise<AgentAiProfileView | null> {
  const current = await readStoredProfiles(db)
  const idx = current.findIndex((p) => p.id === input.id && isProfileActive(p, nowMs))
  if (idx === -1) return null

  const target = current[idx]
  const nextPerms = input.permissions ?? target.permissions
  if (!hasAnyAgentPermission(nextPerms)) {
    throw new Error('Aktifkan minimal satu izin akses atau cabut akses Agent.')
  }

  const nextDuration = input.durationValue ?? target.durationValue
  const nowIso = new Date(nowMs).toISOString()
  const updated: StoredAgentProfile = {
    ...target,
    label: input.label !== undefined ? input.label.trim() : target.label,
    permissions: nextPerms,
    durationValue: nextDuration,
    expiresAt:
      input.durationValue !== undefined
        ? computeExpiresAt(nextDuration, nowMs)
        : target.expiresAt,
    updatedAt: nowIso,
  }

  const nextList = [...current]
  nextList[idx] = updated
  await writeStoredProfiles(db, nextList)
  return toProfileView(updated)
}

export async function revokeAgentAiProfile(
  db: DbConnection,
  id: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const current = await readStoredProfiles(db)
  const idx = current.findIndex((p) => p.id === id && !p.revokedAt)
  if (idx === -1) return false

  const nextList = [...current]
  nextList[idx] = {
    ...nextList[idx],
    revokedAt: new Date(nowMs).toISOString(),
    updatedAt: new Date(nowMs).toISOString(),
  }
  await writeStoredProfiles(db, nextList)
  return true
}

export async function resolveActiveProfileByToken(
  db: DbConnection,
  rawToken: string,
  nowMs = Date.now(),
): Promise<AgentAiProfileView | null> {
  const trimmed = rawToken.trim()
  if (!/^(ag|cc|cx)_[A-Za-z0-9_-]{20,64}$/.test(trimmed)) return null
  const incomingHashBuf = Buffer.from(hashAgentToken(trimmed), 'hex')
  const all = await readStoredProfiles(db)
  for (const profile of all) {
    if (!isProfileActive(profile, nowMs)) continue
    const storedBuf = Buffer.from(profile.tokenHash, 'hex')
    if (
      storedBuf.length === incomingHashBuf.length &&
      timingSafeEqual(storedBuf, incomingHashBuf)
    ) {
      return toProfileView(profile)
    }
  }
  return null
}

function isMcpToolAllowedForProfile(toolName: string, perms: AgentPermissionSet): boolean {
  const mods = perms.websiteModules
  switch (toolName) {
    case 'getTrackerSummary':
      return mods.overview !== 'off'
    case 'listContentPhotos':
      return mods.content !== 'off' || mods.brand_product !== 'off'
    case 'heartbeat':
    case 'fetchTasks':
      return mods.auto_comment !== 'off'
    case 'claimTask':
    case 'reportPosting':
    case 'failTask':
    case 'attachFailureScreenshot':
      return mods.auto_comment === 'write'
    case 'submitHunts':
      return mods.hunting === 'write'
    default:
      return false
  }
}

export async function handleScopedFounderMcpPost(
  request: Request,
  db: DbConnection,
  profile: AgentAiProfileView,
): Promise<Response> {
  const parsedBody = await request.json().catch(() => null)
  const allowedTools = MCP_TOOLS.filter((tool) =>
    isMcpToolAllowedForProfile(tool.name, profile.permissions),
  )

  const server = new Server(
    { name: 'affiliate-livougroup-scoped', version: '1.0.0' },
    {
      capabilities: { tools: {} },
      instructions:
        'Koneksi MCP Affiliate LivouGroup dengan batas izin Founder per-Agent. Hanya tool sesuai hak akses aktif yang tersedia.',
    },
  )

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: allowedTools }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params
    if (!isMcpToolAllowedForProfile(name, profile.permissions)) {
      return {
        content: [
          {
            type: 'text',
            text: `Tool "${name}" tidak diizinkan untuk profil akses Agent ini.`,
          },
        ],
        isError: true,
      }
    }
    const result = await dispatchTool(db, name, (args ?? {}) as Record<string, unknown>)
    return {
      content: [{ type: 'text', text: result.text }],
      ...(result.isError ? { isError: true } : {}),
    }
  })

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  return transport.handleRequest(request, { parsedBody })
}
