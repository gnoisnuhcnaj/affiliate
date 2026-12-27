import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, inArray, lt, sql, asc } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { CallToolResultSchema, type Tool, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { DbConnection } from '@/db'
import { workspaceBridges, nativeMobileSessions as sessions, nativeMobileJobs as jobs } from '@/db/schema'
import { encryptSecret, decryptSecret } from '@/lib/crypto'
import { withScopedBridgeTransaction } from './bridge-auth'
import { assertNativeSession, nativeCatalogDigest, nativeCatalogSchema, nativeCommandSchema, nativeValueDigest, nativeSessionSchema, nativeProofSchema, type NativeMobileSession, type NativeMobileClaim, type NativeMobileProof, type NativeConnectorBinding } from '@/connector/protocol/native-mobile-session'

type Transaction = <T>(run: (tx: DbConnection) => Promise<T>) => Promise<T>
type Command = ReturnType<typeof nativeCommandSchema.parse>
export interface NativeAdmission {
  operationId: string
  session: NativeMobileSession
  command: Command
  /** Exact server-derived user/grant/file-consent identity. Never accept this directly from JSON. */
  authority: Record<string, unknown>
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const idPattern = /^[A-Za-z0-9_-]{1,100}$/
const NATIVE_SESSION_TTL_MS = 24 * 60 * 60_000
/** A request whose answer got lost is sent again within this time; later it is a new request. */
const RETRY_WINDOW_MS = 150_000
/** The caller stops waiting after two minutes. A tap carried out later would hit another screen. */
const QUEUE_LIMIT_MS = 100_000
/** Looking twice does no harm, while an old answer shows a screen that is no longer there. */
const isRead = (command: Command) => /^mobile_(?:get|list)_|^mobile_take_screenshot$/.test(command.name)

/** Internal persistence operations. The caller must wrap EVERY operation in its authenticated,
 * restricted-role workspace/bridge transaction. authorize rechecks durable user authority at
 * enqueue, poll, checkpoint and readback; complete verifies the exact claim proof and active
 * dispatch-authorized lease so mid-flight access token rotation never wedges an executed action.
 */
interface NativeDbOptions {
  transaction: Transaction
  scope: NativeConnectorBinding
  authorize(tx: DbConnection, admission: NativeAdmission, now: number): Promise<void>
  now?: () => number
  /** Match the approved operation deadline; cloud allocation can exceed the default two minutes. */
  leaseMs?: number
}

/** Bind every transaction to the current hashed machine credential with owner-role rejection. */
export function createAuthenticatedNativeDbOperations(db: DbConnection, credential: string, options: Omit<NativeDbOptions, 'transaction'>) {
  const expected = structuredClone(options.scope)
  return createNativeDbOperations({ ...options, transaction: run => withScopedBridgeTransaction(db, credential, (tx, fresh) => {
    if (fresh.workspaceId !== expected.workspaceId || fresh.bridgeId !== expected.bridgeId || fresh.generation !== expected.generation) throw new Error('Native credential/session binding mismatch')
    return run(tx)
  }) })
}

export function createNativeDbOperations(options: NativeDbOptions) {
  const scope = structuredClone(options.scope), now = options.now ?? Date.now
  const leaseMs = options.leaseMs ?? 120_000
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 1_800_000) throw new Error('Invalid native claim lease')
  if (!idPattern.test(scope.workspaceId) || !idPattern.test(scope.bridgeId) || !Number.isSafeInteger(scope.generation) || scope.generation < 1) throw new Error('Invalid native database binding')
  const sessionFromRow = (row: typeof sessions.$inferSelect) => nativeSessionSchema.parse({ workspaceId: row.workspaceId, bridgeId: row.bridgeId, generation: row.generation, sessionId: row.id, catalogDigest: row.catalogDigest, expiresAt: row.expiresAt })
  async function locked<T>(run: (tx: DbConnection) => Promise<T>): Promise<T> {
    return options.transaction(async tx => {
      const context = await tx.execute(sql`select current_setting('app.workspace_id', true) as workspace_id`)
      const rows = ('rows' in context ? context.rows : context) as Array<{ workspace_id: string | null }>
      if (rows.length !== 1 || rows[0].workspace_id !== scope.workspaceId) throw new Error('Authenticated transaction scope required')
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bridge-credential:${scope.bridgeId}`}))`)
      const [bridge] = await tx.select({ generation: workspaceBridges.generation, revokedAt: workspaceBridges.revokedAt, credentialHash: workspaceBridges.credentialHash }).from(workspaceBridges).where(and(eq(workspaceBridges.id, scope.bridgeId), eq(workspaceBridges.workspaceId, scope.workspaceId)))
      if (!bridge || bridge.revokedAt || !bridge.credentialHash || bridge.generation !== scope.generation) throw new Error('Native bridge revoked or changed')
      return run(tx)
    })
  }
  function sameScope(binding: NativeConnectorBinding) {
    if (binding.workspaceId !== scope.workspaceId || binding.bridgeId !== scope.bridgeId || binding.generation !== scope.generation) throw new Error('Native bridge scope mismatch')
  }
  async function loadSession(tx: DbConnection, supplied: NativeMobileSession) {
    sameScope(supplied)
    const [row] = await tx.select().from(sessions).where(and(eq(sessions.id, supplied.sessionId), eq(sessions.workspaceId, scope.workspaceId), eq(sessions.bridgeId, scope.bridgeId)))
    if (!row || row.revokedAt) throw new Error('Native session unavailable')
    const bound = sessionFromRow(row)
    assertNativeSession(bound, supplied, now())
    if (row.catalogDigest !== supplied.catalogDigest) throw new Error('Stored native catalog changed')
    return row
  }
  const readCommand = (row: typeof jobs.$inferSelect) => {
    const command = nativeCommandSchema.parse(JSON.parse(decryptSecret(row.commandEncrypted)))
    if (nativeValueDigest(command) !== row.digest) throw new Error('Stored native command changed')
    return command
  }
  async function authority(tx: DbConnection, session: NativeMobileSession, row: typeof jobs.$inferSelect) {
    const value: unknown = JSON.parse(decryptSecret(row.authorityEncrypted))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid stored authority')
    await options.authorize(tx, { operationId: row.operationId, session, command: readCommand(row), authority: value as Record<string, unknown> }, now())
  }
  async function loadClaimedJob(tx: DbConnection, proof: NativeMobileProof) {
    await loadSession(tx, proof.session)
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, proof.jobId), eq(jobs.workspaceId, scope.workspaceId), eq(jobs.sessionId, proof.session.sessionId)))
    if (!job || job.claimHash !== hash(proof.claimToken) || job.leaseExpiresAt !== proof.expiresAt || job.digest !== proof.digest || !(Date.parse(job.expiresAt) > now())) throw new Error('Native claim proof unavailable')
    return job
  }
  async function loadProof(tx: DbConnection, proof: NativeMobileProof) {
    const job = await loadClaimedJob(tx, proof)
    await authority(tx, proof.session, job)
    return job
  }
  /** True while a command may still be running. Once its lease has ended the connector has stopped it,
   * so an outcome nobody confirmed stays on record as `unknown` without holding up what comes next.
   */
  async function expireActive(tx: DbConnection) {
    const active = await tx.select({ job: jobs }).from(jobs).innerJoin(sessions, and(eq(sessions.id, jobs.sessionId), eq(sessions.workspaceId, jobs.workspaceId)))
      .where(and(eq(sessions.bridgeId, scope.bridgeId), eq(jobs.workspaceId, scope.workspaceId), inArray(jobs.status, ['claimed','dispatch_authorized'])))
    let blocked = false
    for (const { job } of active) {
      if (!(Date.parse(job.leaseExpiresAt ?? '') > now())) {
        const status = job.status === 'dispatch_authorized' ? 'unknown' : 'cancelled'
        await tx.update(jobs).set({ status }).where(eq(jobs.id, job.id))
      } else blocked = true
    }
    return blocked
  }
  return {
    async readCatalog(supplied: NativeMobileSession): Promise<Tool[]> {
      const session = nativeSessionSchema.parse(supplied)
      return locked(async tx => {
        const row = await loadSession(tx, session)
        const tools = nativeCatalogSchema.parse(JSON.parse(decryptSecret(row.catalogEncrypted)))
        if (nativeCatalogDigest(tools) !== row.catalogDigest) throw new Error('Stored native catalog changed')
        return tools
      })
    },
    async registerCatalog(binding: NativeConnectorBinding, input: Tool[], digest: string): Promise<NativeMobileSession> {
      sameScope(binding)
      const tools = nativeCatalogSchema.parse(input)
      if (nativeCatalogDigest(tools) !== digest) throw new Error('Native catalog digest mismatch')
      if (Buffer.byteLength(JSON.stringify(tools)) > 1024 * 1024) throw new Error('Native catalog exceeds storage budget')
      const encrypted = encryptSecret(JSON.stringify(tools))
      return locked(async tx => {
        await expireActive(tx)
        // Re-register creates a fresh session, never extends a previous claim/credential.
        await tx.update(sessions).set({ revokedAt: new Date(now()).toISOString() }).where(and(eq(sessions.workspaceId, scope.workspaceId), eq(sessions.bridgeId, scope.bridgeId), sql`${sessions.revokedAt} is null`))
        const [row] = await tx.insert(sessions).values({ id: nanoid(), ...scope, catalogDigest: digest, catalogEncrypted: encrypted, expiresAt: new Date(now() + NATIVE_SESSION_TTL_MS).toISOString() }).returning()
        return sessionFromRow(row)
      })
    },
    async enqueue(supplied: NativeMobileSession, operationId: string, input: unknown, rawAuthority: Record<string, unknown>) {
      const session = nativeSessionSchema.parse(supplied), command = nativeCommandSchema.parse(input), authorityBinding = structuredClone(rawAuthority)
      if (!idPattern.test(operationId)) throw new Error('Invalid native operation identity')
      const digest = nativeValueDigest(command), authorityDigest = nativeValueDigest(authorityBinding)
      if (Buffer.byteLength(JSON.stringify(command)) > 1024 * 1024 || Buffer.byteLength(JSON.stringify(authorityBinding)) > 64 * 1024) throw new Error('Native command exceeds storage budget')
      return locked(async tx => {
        const row = await loadSession(tx, session)
        const tools = nativeCatalogSchema.parse(JSON.parse(decryptSecret(row.catalogEncrypted)))
        if (nativeCatalogDigest(tools) !== session.catalogDigest || !tools.some(tool => tool.name === command.name)) throw new Error('Native tool is not in the bound catalog')
        await options.authorize(tx, { operationId, session, command, authority: authorityBinding }, now())
        // Some clients count their requests from the start again without opening a new session. The
        // same number then stands for another request, which gets an operation of its own.
        const used = await tx.select().from(jobs).where(and(eq(jobs.workspaceId, scope.workspaceId), eq(jobs.sessionId, session.sessionId), sql`(${jobs.operationId} = ${operationId} or starts_with(${jobs.operationId}, ${`${operationId}-r`}))`))
        const nameOf = (reuse: number) => reuse === 0 ? operationId : `${operationId}-r${reuse}`
        const prior = used.find(job => job.operationId === nameOf(used.length - 1))
        const isRetry = prior && prior.digest === digest && now() - Date.parse(prior.createdAt) < RETRY_WINDOW_MS && !(isRead(command) && prior.status === 'completed')
        if (isRetry) {
          if (nativeValueDigest(JSON.parse(decryptSecret(prior.authorityEncrypted))) !== authorityDigest) throw new Error('Native operation already bound differently')
          return { id: prior.id, status: prior.status, operationId: prior.operationId }
        }
        const [created] = await tx.insert(jobs).values({ id: nanoid(), workspaceId: scope.workspaceId, sessionId: session.sessionId, operationId: nameOf(used.length), createdAt: new Date(now()).toISOString(), digest, commandEncrypted: encryptSecret(JSON.stringify(command)), authorityEncrypted: encryptSecret(JSON.stringify(authorityBinding)), expiresAt: session.expiresAt }).returning()
        return { id: created.id, status: created.status, operationId: created.operationId }
      })
    },
    /** Takes back a command nobody waits for any more. False once the connector may have started it. */
    async withdraw(supplied: NativeMobileSession, operationId: string): Promise<boolean> {
      const session = nativeSessionSchema.parse(supplied)
      sameScope(session)
      return locked(async tx => {
        const withdrawn = await tx.update(jobs).set({ status: 'cancelled' }).where(and(eq(jobs.workspaceId, scope.workspaceId), eq(jobs.sessionId, session.sessionId), eq(jobs.operationId, operationId), eq(jobs.status, 'queued'))).returning()
        return withdrawn.length > 0
      })
    },
    async poll(binding: NativeConnectorBinding, supplied: NativeMobileSession): Promise<NativeMobileClaim | null> {
      sameScope(binding)
      const session = nativeSessionSchema.parse(supplied)
      return locked(async tx => {
        await loadSession(tx, session)
        if (await expireActive(tx)) return null
        await tx.update(jobs).set({ status: 'cancelled' }).where(and(eq(jobs.workspaceId, scope.workspaceId), eq(jobs.sessionId, session.sessionId), eq(jobs.status, 'queued'), lt(jobs.createdAt, new Date(now() - QUEUE_LIMIT_MS).toISOString())))
        const [job] = await tx.select().from(jobs).where(and(eq(jobs.workspaceId, scope.workspaceId), eq(jobs.sessionId, session.sessionId), eq(jobs.status, 'queued'))).orderBy(asc(jobs.createdAt), asc(jobs.id)).limit(1)
        if (!job) return null
        if (!(Date.parse(job.expiresAt) > now())) { await tx.update(jobs).set({ status: 'cancelled' }).where(eq(jobs.id, job.id)); return null }
        await authority(tx, session, job)
        const claimToken = randomBytes(32).toString('base64url'), expiresAt = new Date(Math.min(now() + leaseMs, Date.parse(session.expiresAt), Date.parse(job.expiresAt))).toISOString()
        await tx.update(jobs).set({ status: 'claimed', claimHash: hash(claimToken), leaseExpiresAt: expiresAt }).where(eq(jobs.id, job.id))
        return { session, jobId: job.id, claimToken, expiresAt, digest: job.digest, command: readCommand(job) }
      })
    },
    async checkpoint(binding: NativeConnectorBinding, input: NativeMobileProof): Promise<{ ok: true }> {
      sameScope(binding)
      const proof = nativeProofSchema.parse(input)
      return locked(async tx => {
        const job = await loadProof(tx, proof)
        if (job.status !== 'claimed' || !(Date.parse(job.leaseExpiresAt ?? '') > now())) throw new Error('Native dispatch already authorized or expired')
        await tx.update(jobs).set({ status: 'dispatch_authorized' }).where(eq(jobs.id, job.id))
        return { ok: true }
      })
    },
    async complete(binding: NativeConnectorBinding, rawProof: NativeMobileProof, input: CallToolResult): Promise<{ ok: true }> {
      sameScope(binding)
      const proof = nativeProofSchema.parse(rawProof)
      const result = CallToolResultSchema.parse(input), digest = nativeValueDigest(result)
      if (Buffer.byteLength(JSON.stringify(result)) > 16 * 1024 * 1024) throw new Error('Native result exceeds storage budget')
      return locked(async tx => {
        // Dispatch was already authorized at checkpoint; avoid re-running access-token expiry checks
        // here so a mid-flight token rotation cannot leave an executed phone action wedged as unknown.
        const job = await loadClaimedJob(tx, proof)
        if (['completed','failed'].includes(job.status)) {
          if (job.resultDigest !== digest) throw new Error('Native completion differs from persisted result')
          return { ok: true }
        }
        if (job.status !== 'dispatch_authorized' || !(Date.parse(job.leaseExpiresAt ?? '') > now())) throw new Error('Native completion uncertain or expired')
        await tx.update(jobs).set({ status: result.isError ? 'failed' : 'completed', resultDigest: digest, resultEncrypted: encryptSecret(JSON.stringify(result)) }).where(eq(jobs.id, job.id))
        return { ok: true }
      })
    },
    async readResult(supplied: NativeMobileSession, operationId: string, expectedAuthority: Record<string, unknown>) {
      const session = nativeSessionSchema.parse(supplied), expectedDigest = nativeValueDigest(expectedAuthority)
      return locked(async tx => {
        await loadSession(tx, session)
        const [job] = await tx.select().from(jobs).where(and(eq(jobs.workspaceId, scope.workspaceId), eq(jobs.sessionId, session.sessionId), eq(jobs.operationId, operationId)))
        if (!job) return null
        if (nativeValueDigest(JSON.parse(decryptSecret(job.authorityEncrypted))) !== expectedDigest) throw new Error('Native result authority mismatch')
        await authority(tx, session, job)
        const result = job.resultEncrypted && ['completed','failed'].includes(job.status) ? CallToolResultSchema.parse(JSON.parse(decryptSecret(job.resultEncrypted))) : undefined
        if (result && nativeValueDigest(result) !== job.resultDigest) throw new Error('Native result digest mismatch')
        return { id: job.id, status: job.status, result }
      })
    },
  }
}
