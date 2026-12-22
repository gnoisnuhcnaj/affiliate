import 'server-only'
import { eq } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts } from '@/db/schema'
import { getQueueRow } from './api-auto-schedule'
import { getProvider } from './automate-tools/registry'
import { resolveEngineCredential } from './automate-tools/credentials'
import { ensureLegacyBufferConnection, listBufferConnections, resolveBufferConnection } from './buffer-connections'
import { toStageClient } from './automate-tools/stage-adapter'
import { startAutoMain, startMobileMcpComment, startMobileMcpMain, usesMobileMcpForRow, type StartResult } from './publication-dispatch'
import { listProviders } from './automate-tools/registry'
import { matchesAkun } from './account-connection'
import { reconcileInFlight, type ReconcileOutcome } from './publication-reconcile'
import type { AccountDeviceSlotSummary } from './device-slot-types'
import { getAccountDeviceSlotMap, lookupDeviceSlot } from './workspaces/device-account-slots'

export interface DispatchQueueOptions {
  now?: number
  inTransaction?: boolean
  skipDeviceLock?: boolean
  deviceSlot?: AccountDeviceSlotSummary
}

export async function reconcileProviders(db: DbConnection): Promise<ReconcileOutcome[]> {
  const outcomes: ReconcileOutcome[] = []
  for (const provider of listProviders()) {
    if (provider.id === 'buffer') {
      for (const connection of await listBufferConnections(db)) {
        const credential = await resolveBufferConnection(db, connection.id, true)
        const client = provider.createClient(credential)
        if (!client) continue
        try { outcomes.push(...await reconcileInFlight(db, toStageClient(client), 'buffer', connection.organizationId, connection.id)) } catch { /* Isolate a failed connection from the others. */ }
      }
      continue
    }
    const credential = await resolveEngineCredential(db, provider.id)
    const client = provider.createClient(credential)
    if (!client) continue
    outcomes.push(...await reconcileInFlight(db, toStageClient(client), provider.id, credential?.organizationId))
  }
  return outcomes
}

/** Resolve the Akun's provider, never the deployment's default client. */
export async function dispatchQueueMain(
  db: DbConnection,
  queueId: string,
  expectedRevision: number | undefined,
  scheduledAt: string,
  options?: DispatchQueueOptions,
): Promise<StartResult> {
  const row = await getQueueRow(db, queueId)
  if (!row) return { ok: false, error: 'Baris tidak ditemukan' }
  const [initialAccount] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
  if (!initialAccount || initialAccount.archivedAt) return { ok: false, error: 'Akun tujuan tidak tersedia atau belum ditautkan' }
  const deviceSlot =
    options?.deviceSlot !== undefined
      ? options.deviceSlot
      : lookupDeviceSlot(await getAccountDeviceSlotMap(db), {
          id: initialAccount.id,
          platform: row.platform,
          username: initialAccount.username,
        })
  if (
    deviceSlot &&
    usesMobileMcpForRow({
      platform: row.platform,
      providerId: initialAccount.automateTool,
      integrationId: initialAccount.postnifyIntegrationId,
      connectionStatus: initialAccount.postnifyStatus,
      deviceSlot,
    })
  ) {
    return startMobileMcpMain(db, queueId, {
      deviceSlot,
      expectedRevision,
      scheduledAt,
      now: options?.now,
      inTransaction: options?.inTransaction,
      skipDeviceLock: options?.skipDeviceLock,
    })
  }
  await ensureLegacyBufferConnection(db)
  const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
  if (!account || account.archivedAt) return { ok: false, error: 'Akun tujuan tidak tersedia atau belum ditautkan' }
  if (!account.postnifyIntegrationId) return { ok: false, error: 'Akun tujuan tidak tersedia atau belum ditautkan' }
  const provider = getProvider(account.automateTool)
  if (!provider) return { ok: false, error: 'Automate Tools tidak dikenal' }
  const buffer = provider.id === 'buffer' ? await resolveBufferConnection(db, account.bufferConnectionId) : null
  const credential = provider.id === 'buffer' ? buffer : await resolveEngineCredential(db, provider.id)
  const client = provider.createClient(credential)
  if (!client || !credential) return { ok: false, error: `${provider.label} belum dikonfigurasi` }
  // Recheck live channel health before any claim/network mutation.
  if (provider.id === 'buffer') {
    const channels = await client.listAccounts()
    const channel = channels.find((item) => item.id === account.postnifyIntegrationId)
    if (!channel || channel.platform !== account.platform || channel.disconnected || channel.locked || channel.nativeAccountId !== account.automateToolNativeAccountId || (account.platform === 'facebook' ? !account.automateToolIdentityConfirmed : !matchesAkun(channel, account))) return { ok: false, error: 'Channel Buffer berubah atau tidak tersedia — periksa koneksi akun' }
  }
  return startAutoMain(db, queueId, {
    client: toStageClient(client), automateToolConfigured: true, expectedRevision, scheduledAt, now: options?.now,
    target: { providerId: provider.id, accountId: account.postnifyIntegrationId, organizationId: credential.organizationId, ...(buffer ? { scopeRevision: buffer.revision, connectionId: buffer.id } : {}) },
  })
}

/** Schedule standalone automated self-comment (`kind = 'comment'`) through a bound Android phone. */
export async function dispatchQueueComment(
  db: DbConnection,
  queueId: string,
  expectedRevision: number | undefined,
  scheduledAt: string,
  options?: { now?: number },
): Promise<StartResult> {
  const row = await getQueueRow(db, queueId)
  if (!row) return { ok: false, error: 'Baris tidak ditemukan' }
  const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId)).limit(1)
  if (!account || account.archivedAt) return { ok: false, error: 'Akun tujuan tidak tersedia atau belum ditautkan' }
  const deviceSlots = await getAccountDeviceSlotMap(db)
  const deviceSlot = lookupDeviceSlot(deviceSlots, {
    id: account.id,
    platform: row.platform,
    username: account.username,
  })
  if (
    !deviceSlot ||
    !usesMobileMcpForRow({
      platform: row.platform,
      providerId: account.automateTool,
      integrationId: account.postnifyIntegrationId,
      connectionStatus: account.postnifyStatus,
      deviceSlot,
    })
  ) {
    return { ok: false, error: 'Otomasi komentar saat ini hanya tersedia melalui HP terhubung (Mobile MCP)' }
  }
  return startMobileMcpComment(db, queueId, {
    deviceSlot,
    expectedRevision,
    scheduledAt,
    now: options?.now,
  })
}
