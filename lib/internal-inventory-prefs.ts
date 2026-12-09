import 'server-only'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { appSettings } from '@/db/schema'

export const INTERNAL_INVENTORY_PREFS_KEY = 'internal_inventory_ui_prefs_v1'

const connectorOptionSchema = z.strictObject({
  agentControlEnabled: z.boolean().default(true),
  autoAdbHeal: z.boolean().default(true),
})

export const internalInventoryPrefsSchema = z.strictObject({
  computerAliases: z.record(z.string().max(100), z.string().trim().min(1).max(100)).default({}),
  deviceAliases: z.record(z.string().max(100), z.string().trim().min(1).max(100)).default({}),
  hiddenDeviceIds: z.array(z.string().max(100)).max(500).default([]),
  connectorOptions: z.record(z.string().max(100), connectorOptionSchema).default({}),
})

export type InternalInventoryPrefs = z.infer<typeof internalInventoryPrefsSchema>

export function createEmptyInternalInventoryPrefs(): InternalInventoryPrefs {
  return {
    computerAliases: {},
    deviceAliases: {},
    hiddenDeviceIds: [],
    connectorOptions: {},
  }
}

export async function getInternalInventoryPrefs(
  db: DbConnection,
): Promise<InternalInventoryPrefs> {
  const rows = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, INTERNAL_INVENTORY_PREFS_KEY))
    .limit(1)
  const raw = rows[0]?.value
  if (!raw) return createEmptyInternalInventoryPrefs()
  try {
    const parsed = internalInventoryPrefsSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : createEmptyInternalInventoryPrefs()
  } catch {
    return createEmptyInternalInventoryPrefs()
  }
}

async function saveInternalInventoryPrefs(
  db: DbConnection,
  prefs: InternalInventoryPrefs,
): Promise<InternalInventoryPrefs> {
  const validated = internalInventoryPrefsSchema.parse(prefs)
  const nowIso = new Date().toISOString()
  const serialized = JSON.stringify(validated)
  await db
    .insert(appSettings)
    .values({
      key: INTERNAL_INVENTORY_PREFS_KEY,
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
  return validated
}

export const internalInventoryPrefsMutationSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('rename_computer'),
    bridgeId: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(100),
  }),
  z.strictObject({
    action: z.literal('rename_device'),
    deviceId: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(100),
  }),
  z.strictObject({
    action: z.literal('hide_device'),
    deviceId: z.string().trim().min(1).max(100),
    hidden: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('set_connector_option'),
    bridgeId: z.string().trim().min(1).max(100),
    agentControlEnabled: z.boolean().optional(),
    autoAdbHeal: z.boolean().optional(),
  }),
])

export type InternalInventoryPrefsMutation = z.infer<typeof internalInventoryPrefsMutationSchema>

export async function mutateInternalInventoryPrefs(
  db: DbConnection,
  mutation: InternalInventoryPrefsMutation,
): Promise<InternalInventoryPrefs> {
  const current = await getInternalInventoryPrefs(db)

  if (mutation.action === 'rename_computer') {
    return saveInternalInventoryPrefs(db, {
      ...current,
      computerAliases: {
        ...current.computerAliases,
        [mutation.bridgeId]: mutation.name,
      },
    })
  }

  if (mutation.action === 'rename_device') {
    return saveInternalInventoryPrefs(db, {
      ...current,
      deviceAliases: {
        ...current.deviceAliases,
        [mutation.deviceId]: mutation.name,
      },
    })
  }

  if (mutation.action === 'hide_device') {
    const set = new Set(current.hiddenDeviceIds)
    if (mutation.hidden) {
      set.add(mutation.deviceId)
    } else {
      set.delete(mutation.deviceId)
    }
    return saveInternalInventoryPrefs(db, {
      ...current,
      hiddenDeviceIds: [...set],
    })
  }

  const prevOpt = current.connectorOptions[mutation.bridgeId] ?? {
    agentControlEnabled: true,
    autoAdbHeal: true,
  }
  return saveInternalInventoryPrefs(db, {
    ...current,
    connectorOptions: {
      ...current.connectorOptions,
      [mutation.bridgeId]: {
        agentControlEnabled: mutation.agentControlEnabled ?? prevOpt.agentControlEnabled,
        autoAdbHeal: mutation.autoAdbHeal ?? prevOpt.autoAdbHeal,
      },
    },
  })
}
