import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts, appSettings, autoScheduleStages } from '@/db/schema'
import { createBufferClient, inspectBufferAccount } from './automate-tools/buffer'
import { engineScopeKey, getEngineScope, saveEngineAccountName, saveEngineCredential, type EngineScope } from './automate-tools/credentials'
import { credentialsSecretConfigured } from './crypto'

export class BufferConnectionConflict extends Error {}

export async function inspectBufferConnection(db: DbConnection, apiKey: string, fetchImpl?: typeof fetch) {
  const [owner, scope] = await Promise.all([inspectBufferAccount(apiKey, { fetchImpl }), getEngineScope(db, 'buffer')])
  return { organizations: owner.organizations, revision: scope?.revision ?? 0 }
}

export async function assertBufferScopeMutable(db: DbConnection): Promise<void> {
  const [stage] = await db.select({ id: autoScheduleStages.id }).from(autoScheduleStages).where(and(
    eq(autoScheduleStages.providerId, 'buffer'), inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
  )).limit(1)
  if (stage) throw new BufferConnectionConflict('Publikasi Buffer masih berjalan atau belum pasti — selesaikan sebelum mengubah organisasi atau menghapus kunci')
}

export async function saveBufferConnection(
  db: DbConnection,
  input: { apiKey: string; organizationId: string; expectedRevision: number },
  fetchImpl?: typeof fetch,
): Promise<EngineScope> {
  if (!credentialsSecretConfigured()) throw new Error('CREDENTIALS_SECRET belum dikonfigurasi di server')
  const owner = await inspectBufferAccount(input.apiKey, { fetchImpl })
  const organization = owner.organizations.find((item) => item.id === input.organizationId)
  if (!organization) throw new Error('Pilih organisasi Buffer yang dapat diakses oleh API key ini')
  await createBufferClient({ apiKey: input.apiKey, organizationId: organization.id, fetchImpl }).listAccounts()
  return db.transaction(async (tx) => {
    const connection = tx as DbConnection
    // Serialize scope revisions and stage claims across PostgreSQL requests.
    await tx.execute(sql`select pg_advisory_xact_lock(74291)`)
    const before = await getEngineScope(connection, 'buffer')
    if ((before?.revision ?? 0) !== input.expectedRevision) throw new BufferConnectionConflict('Koneksi sudah berubah — periksa ulang sebelum menyimpan')
    if (before && (before.organizationId !== organization.id || before.accountId !== owner.id)) await assertBufferScopeMutable(connection)
    const scope = { organizationId: organization.id, accountId: owner.id, name: organization.name, revision: (before?.revision ?? 0) + 1 }
    await saveEngineCredential(connection, 'buffer', input.apiKey.trim())
    await tx.insert(appSettings).values({ key: engineScopeKey('buffer'), value: JSON.stringify(scope) }).onConflictDoUpdate({ target: appSettings.key, set: { value: JSON.stringify(scope) } })
    await saveEngineAccountName(connection, 'buffer', organization.name)
    if (before?.organizationId !== organization.id || before?.accountId !== owner.id) {
      await tx.update(accounts).set({ postnifyStatus: 'unknown', postnifyCheckedAt: null, automateToolNativeAccountId: null, automateToolIdentityConfirmed: false }).where(eq(accounts.automateTool, 'buffer'))
    }
    return scope
  })
}
