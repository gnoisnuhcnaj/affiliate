import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import { accounts, appSettings, autoScheduleStages, bufferConnections, unggahans } from '@/db/schema'
import { decryptSecret, encryptSecret } from './crypto'
import { inspectBufferAccount, createBufferClient } from './automate-tools/buffer'

export const LEGACY_BUFFER_CONNECTION_ID = 'buffer-legacy'

/** Copy ciphertext, never plaintext, and bind only history with the same organization. */
export async function ensureLegacyBufferConnection(db: DbConnection): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74291)`)
    const [existing] = await tx.select({ id: bufferConnections.id }).from(bufferConnections).where(eq(bufferConnections.id, LEGACY_BUFFER_CONNECTION_ID))
    if (existing) return
    const settings = await tx.select().from(appSettings)
    const encrypted = settings.find((row) => row.key === 'engine_api_key:buffer')?.value
    const raw = settings.find((row) => row.key === 'engine_scope:buffer')?.value
    if (!encrypted || !raw) return
    let scope: { organizationId?: unknown; name?: unknown; accountId?: unknown; revision?: unknown }
    try { scope = JSON.parse(raw) } catch { return }
    if (typeof scope.organizationId !== 'string' || typeof scope.name !== 'string' || typeof scope.accountId !== 'string' || typeof scope.revision !== 'number') return
    await tx.insert(bufferConnections).values({ id: LEGACY_BUFFER_CONNECTION_ID, organizationId: scope.organizationId, organizationName: scope.name, ownerAccountId: scope.accountId, credentialEncrypted: encrypted, revision: scope.revision }).onConflictDoNothing()
    const [legacy] = await tx.select({ id: bufferConnections.id }).from(bufferConnections).where(eq(bufferConnections.id, LEGACY_BUFFER_CONNECTION_ID))
    if (!legacy) return
    await tx.update(accounts).set({ bufferConnectionId: legacy.id }).where(and(eq(accounts.automateTool, 'buffer'), isNull(accounts.bufferConnectionId)))
    await tx.update(autoScheduleStages).set({ bufferConnectionId: legacy.id }).where(and(eq(autoScheduleStages.providerId, 'buffer'), eq(autoScheduleStages.providerOrganizationId, scope.organizationId), isNull(autoScheduleStages.bufferConnectionId)))
    await tx.update(unggahans).set({ bufferConnectionId: legacy.id }).where(and(eq(unggahans.providerId, 'buffer'), eq(unggahans.providerOrganizationId, scope.organizationId), isNull(unggahans.bufferConnectionId)))
  })
}

export async function listBufferConnections(db: DbConnection, { readOnly = false }: { readOnly?: boolean } = {}) {
  if (!readOnly) await ensureLegacyBufferConnection(db)
  return db.select({ id: bufferConnections.id, organizationId: bufferConnections.organizationId, organizationName: bufferConnections.organizationName, revision: bufferConnections.revision, archivedAt: bufferConnections.archivedAt }).from(bufferConnections)
}

export async function resolveBufferConnection(db: DbConnection, id: string | null, historical = false, materializeLegacy = true) {
  if (materializeLegacy) await ensureLegacyBufferConnection(db)
  if (!id) return null
  const [row] = await db.select().from(bufferConnections).where(eq(bufferConnections.id, id)).limit(1)
  if (!row || (!historical && row.archivedAt)) return null
  try { return { source: 'app' as const, secret: decryptSecret(row.credentialEncrypted), organizationId: row.organizationId, revision: row.revision, id: row.id, organizationName: row.organizationName } } catch { return null }
}

export async function saveBufferConnectionEntry(db: DbConnection, input: { apiKey: string; organizationId: string; id?: string; expectedRevision?: number }, fetchImpl?: typeof fetch) {
  await ensureLegacyBufferConnection(db)
  const owner = await inspectBufferAccount(input.apiKey, { fetchImpl })
  const organization = owner.organizations.find((item) => item.id === input.organizationId)
  if (!organization) throw new Error('Organisasi tidak dapat diakses')
  await createBufferClient({ apiKey: input.apiKey, organizationId: organization.id, fetchImpl }).listAccounts()
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74291)`)
    const [previous] = input.id ? await tx.select().from(bufferConnections).where(eq(bufferConnections.id, input.id)) : []
    if (input.id && (!previous || previous.archivedAt || previous.revision !== input.expectedRevision)) throw new Error('Koneksi sudah berubah — periksa ulang')
    if (previous && (previous.organizationId !== organization.id || previous.ownerAccountId !== owner.id)) throw new Error('Organisasi dan pemilik koneksi tidak boleh diganti; tambahkan koneksi baru')
    const id = previous?.id ?? nanoid()
    const values = { organizationName: organization.name, credentialEncrypted: encryptSecret(input.apiKey.trim()), revision: (previous?.revision ?? 0) + 1, updatedAt: new Date().toISOString() }
    if (previous) await tx.update(bufferConnections).set(values).where(eq(bufferConnections.id, id))
    else await tx.insert(bufferConnections).values({ id, organizationId: organization.id, ownerAccountId: owner.id, ...values })
    return { id, organizationId: organization.id, organizationName: organization.name, revision: values.revision }
  })
}
