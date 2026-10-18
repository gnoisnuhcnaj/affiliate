import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { accounts } from '@/db/schema'
import { ensureLegacyBufferConnection, resolveBufferConnection } from './buffer-connections'
import type { BufferReadTarget } from './buffer-read-types'

export async function bufferAccountTarget(db: DbConnection, accountId: string): Promise<BufferReadTarget> {
  await ensureLegacyBufferConnection(db)
  const [account] = await db.select({ provider: accounts.automateTool, channel: accounts.postnifyIntegrationId, connectionId: accounts.bufferConnectionId }).from(accounts).where(and(eq(accounts.id, accountId), isNull(accounts.archivedAt))).limit(1)
  if (account?.provider !== 'buffer' || !account.channel) throw new Error('Akun tidak memiliki channel Buffer aktif')
  const credential = await resolveBufferConnection(db, account.connectionId)
  if (!credential?.organizationId) throw new Error('Koneksi Buffer belum dikonfigurasi')
  return { apiKey: credential.secret, organizationId: credential.organizationId, channelId: account.channel }
}
