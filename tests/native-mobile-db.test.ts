import { afterEach, expect, it, vi } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamOrganizations, iamApplications, workspaces, workspaceBridges, nativeMobileJobs } from '@/db/schema'
import { createNativeDbOperations } from '@/lib/workspaces/native-mobile-db'
import { nativeCatalogDigest, nativeValueDigest, nativeClaimProof } from '@/connector/protocol/native-mobile-session'
import type { DbConnection } from '@/db'

const scope = { workspaceId: 'native-workspace', bridgeId: 'native-bridge', generation: 1 }
const tools = [{ name: 'mobile_install_app', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' }, path: { type: 'string' } }, required: ['device','path'] } }]
const command = { name: 'mobile_install_app', arguments: { device: 'selected', path: 'private.apk' } }
afterEach(() => vi.unstubAllEnvs())
async function fixture() {
  vi.stubEnv('CREDENTIALS_SECRET', 'disposable-native-db-encryption-test')
  const db = await createTestDb()
  await db.insert(iamOrganizations).values({ id: 'native-org', name: 'Test' })
  await db.insert(iamApplications).values({ id: 'native-app', name: 'Test' })
  await db.insert(workspaces).values({ id: scope.workspaceId, organizationId: 'native-org', applicationId: 'native-app', name: 'Test' })
  await db.insert(workspaceBridges).values({ id: scope.bridgeId, workspaceId: scope.workspaceId, name: 'Test', hostId: 'native-host', credentialHash: 'a'.repeat(64) })
  // Internal operations run inside the caller's authenticated scoped transaction.
  const transaction = async <T>(run: (tx: DbConnection) => Promise<T>) => db.transaction(async tx => {
    await tx.execute(sql`select set_config('app.workspace_id', ${scope.workspaceId}, true)`)
    return run(tx as DbConnection)
  })
  let now = Date.parse('2026-11-24T12:00:00Z')
  const check = vi.fn(async () => {})
  const ops = createNativeDbOperations({ transaction, scope, authorize: check, now: () => now })
  const session = await ops.registerCatalog(scope, tools, nativeCatalogDigest(tools))
  return { db, ops, scope, session, check, transaction, advance: (ms: number) => { now += ms }, now: () => now }
}

it('persists encrypted native catalog, job and complete result across service instances without replay', async () => {
  const f = await fixture()
  const authority = { grantId: 'exact-grant', identityId: 'exact-human' }
  const queued = await f.ops.enqueue(f.session, 'operation-a', command, authority)
  const restarted = createNativeDbOperations({ transaction: f.transaction, scope, authorize: f.check, now: f.now })
  expect((await restarted.enqueue(f.session, 'operation-a', command, authority)).id).toBe(queued.id)
  const claim = await restarted.poll(scope, f.session)
  expect(claim?.command).toEqual(command)
  const proof = nativeClaimProof(claim!)
  await restarted.checkpoint(scope, proof)
  const result = { content: [{ type: 'text' as const, text: 'private-result' }], structuredContent: { native: true }, _meta: { original: 'preserved' } }
  await restarted.complete(scope, proof, result)
  await restarted.complete(scope, proof, result)
  expect(await restarted.readResult(f.session, 'operation-a', authority)).toMatchObject({ status: 'completed', result })
  expect(await restarted.poll(scope, f.session)).toBeNull()
  expect(f.check).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ session: f.session, command, authority }), expect.any(Number))
  const [stored] = await f.db.select().from(nativeMobileJobs)
  expect(JSON.stringify(stored)).not.toContain('private.apk')
  expect(JSON.stringify(stored)).not.toContain('private-result')
  expect(JSON.stringify(stored)).not.toContain('exact-human')
  await expect(restarted.complete(scope, proof, { content: [] })).rejects.toThrow()
})

it('keeps an uncertain dispatch on record and never repeats it, while the next command goes on after its lease', async () => {
  const f = await fixture()
  await f.ops.enqueue(f.session, 'one', command, { grantId: 'g' })
  const claim = (await f.ops.poll(scope, f.session))!
  await f.ops.checkpoint(scope, nativeClaimProof(claim))
  // It may still be running: nothing else is handed out, not even to a restarted connector.
  f.advance(60_000)
  const early = await f.ops.registerCatalog(scope, tools, nativeCatalogDigest(tools))
  await f.ops.enqueue(early, 'early', command, { grantId: 'g' })
  expect(await f.ops.poll(scope, early)).toBeNull()
  f.advance(61_000)
  const rotated = await f.ops.registerCatalog(scope, tools, nativeCatalogDigest(tools))
  const stored = await f.db.select().from(nativeMobileJobs).where(eq(nativeMobileJobs.operationId, 'one'))
  expect(stored[0].status).toBe('unknown')
  expect(await f.ops.poll(scope, rotated)).toBeNull()
  const two = await f.ops.enqueue(rotated, 'two', command, { grantId: 'g' })
  expect((await f.ops.poll(scope, rotated))?.jobId).toBe(two.id)
  await expect(f.ops.complete(scope, nativeClaimProof(claim), { content: [] })).rejects.toThrow()
})

it('cancels expired undispatched claims and refuses revoked authority before checkpoint', async () => {
  const f = await fixture()
  await f.ops.enqueue(f.session, 'one', command, { grantId: 'g' })
  const claim = (await f.ops.poll(scope, f.session))!
  f.check.mockRejectedValueOnce(new Error('Grant revoked'))
  await expect(f.ops.checkpoint(scope, nativeClaimProof(claim))).rejects.toThrow('Grant revoked')
  f.advance(121_000)
  expect(await f.ops.poll(scope, f.session)).toBeNull()
  expect((await f.db.select().from(nativeMobileJobs))[0].status).toBe('cancelled')
})

it('keeps native errors unchanged and refuses result reads with another authority', async () => {
  const f = await fixture()
  await f.ops.enqueue(f.session, 'error-op', command, { grantId: 'g' })
  const claim = (await f.ops.poll(scope, f.session))!
  const proof = nativeClaimProof(claim)
  await f.ops.checkpoint(scope, proof)
  const result = { isError: true, content: [{ type: 'text' as const, text: 'native platform unsupported' }], _meta: { reason: 'native' } }
  await f.ops.complete(scope, proof, result)
  expect(await f.ops.readResult(f.session, 'error-op', { grantId: 'g' })).toMatchObject({ status: 'failed', result })
  await expect(f.ops.readResult(f.session, 'error-op', { grantId: 'different' })).rejects.toThrow(/authority/)
  await expect(f.ops.checkpoint(scope, proof)).rejects.toThrow(/already authorized/)
})

it('rejects invalid job states and cross-workspace session references at the database boundary', async () => {
  const f = await fixture()
  await expect(f.db.insert(nativeMobileJobs).values({ id: 'invalid', workspaceId: scope.workspaceId, sessionId: f.session.sessionId, operationId: 'bad', digest: 'a'.repeat(64), commandEncrypted: 'bad', authorityEncrypted: 'bad', status: 'claimed', leaseExpiresAt: f.session.expiresAt, expiresAt: f.session.expiresAt })).rejects.toThrow()
  await expect(f.db.insert(nativeMobileJobs).values({ id: 'invalid-scope', workspaceId: 'other', sessionId: f.session.sessionId, operationId: 'bad', digest: 'a'.repeat(64), commandEncrypted: 'bad', authorityEncrypted: 'bad', expiresAt: f.session.expiresAt })).rejects.toThrow()
})

it('rejects an invalid transaction scope before inserting a native catalog', async () => {
  const f = await fixture()
  const unsafe = createNativeDbOperations({ scope, transaction: run => run(f.db as DbConnection), authorize: async () => {} })
  await expect(unsafe.registerCatalog(scope, tools, nativeCatalogDigest(tools))).rejects.toThrow(/transaction scope/)
})

it('drops a command nobody waits for any more instead of tapping a later screen', async () => {
  const f = await fixture()
  const authority = { grantId: 'g' }
  await f.ops.enqueue(f.session, 'lama', command, authority)
  f.advance(101_000)
  const fresh = await f.ops.enqueue(f.session, 'baru', command, authority)
  expect((await f.ops.poll(scope, f.session))?.jobId).toBe(fresh.id)
  expect(await f.ops.readResult(f.session, 'lama', authority)).toMatchObject({ status: 'cancelled' })
  // Too late to take back: the connector already has it.
  expect(await f.ops.withdraw(f.session, 'baru')).toBe(false)

  await f.ops.enqueue(f.session, 'batal', command, authority)
  expect(await f.ops.withdraw(f.session, 'batal')).toBe(true)
  expect(await f.ops.readResult(f.session, 'batal', authority)).toMatchObject({ status: 'cancelled' })
})

it('tells a retried request from a new one that reuses its number', async () => {
  const f = await fixture()
  const authority = { grantId: 'g' }
  const finish = async (text: string) => {
    const claim = (await f.ops.poll(scope, f.session))!
    await f.ops.checkpoint(scope, nativeClaimProof(claim))
    await f.ops.complete(scope, nativeClaimProof(claim), { content: [{ type: 'text', text }] })
    return claim.command
  }
  const other = { ...command, arguments: { device: 'selected', path: 'other.apk' } }
  const first = await f.ops.enqueue(f.session, 'nomor-1', command, authority)
  await finish('pertama')
  // The answer got lost on the way: same request, same operation, nothing is done twice.
  expect(await f.ops.enqueue(f.session, 'nomor-1', command, authority)).toMatchObject({ id: first.id, status: 'completed' })

  // Another command under the same number used to be refused, which looked like a dead phone.
  const second = await f.ops.enqueue(f.session, 'nomor-1', other, authority)
  expect(second.id).not.toBe(first.id)
  expect(await finish('kedua')).toEqual(other)
  expect(await f.ops.readResult(f.session, second.operationId, authority)).toMatchObject({ result: { content: [{ text: 'kedua' }] } })

  // Much later the same tap is a new tap, not an old answer.
  f.advance(10 * 60_000)
  const third = await f.ops.enqueue(f.session, 'nomor-1', other, authority)
  expect([first.id, second.id]).not.toContain(third.id)
  expect(await finish('ketiga')).toEqual(other)
})

it('never answers a look at the phone with an old picture', async () => {
  const f = await fixture()
  const looks = [{ name: 'mobile_take_screenshot', inputSchema: { type: 'object' as const, properties: { device: { type: 'string' } } } }]
  const session = await f.ops.registerCatalog(scope, looks, nativeCatalogDigest(looks))
  const look = { name: 'mobile_take_screenshot', arguments: { device: 'selected' } }
  const first = await f.ops.enqueue(session, 'nomor-1', look, { grantId: 'g' })
  // Still under way: wait for it instead of asking the phone twice.
  expect((await f.ops.enqueue(session, 'nomor-1', look, { grantId: 'g' })).id).toBe(first.id)
  const claim = (await f.ops.poll(scope, session))!
  await f.ops.checkpoint(scope, nativeClaimProof(claim))
  await f.ops.complete(scope, nativeClaimProof(claim), { content: [] })
  expect((await f.ops.enqueue(session, 'nomor-1', look, { grantId: 'g' })).id).not.toBe(first.id)
})

it('rejects cross-workspace/session, forged proof and bridge revocation', async () => {
  const f = await fixture()
  await expect(f.ops.enqueue({ ...f.session, workspaceId: 'other' }, 'one', command, {})).rejects.toThrow()
  await f.ops.enqueue(f.session, 'one', command, { grantId: 'g' })
  const claim = (await f.ops.poll(scope, f.session))!
  await expect(f.ops.checkpoint(scope, { ...nativeClaimProof(claim), claimToken: 'b'.repeat(43) })).rejects.toThrow()
  await f.db.update(workspaceBridges).set({ revokedAt: new Date().toISOString(), generation: 2 }).where(eq(workspaceBridges.id, scope.bridgeId))
  await expect(f.ops.checkpoint(scope, nativeClaimProof(claim))).rejects.toThrow()
  expect(nativeValueDigest(command)).toBe(claim.digest)
})

it('allows complete to succeed after checkpoint even if user access token rotates or expires mid-flight', async () => {
  const f = await fixture()
  await f.ops.enqueue(f.session, 'midflight-rotate', command, { grantId: 'g' })
  const claim = (await f.ops.poll(scope, f.session))!
  const proof = nativeClaimProof(claim)
  await f.ops.checkpoint(scope, proof)
  // Simulate mid-flight access token expiry/rotation: authorize would reject, but complete checks claim proof + lease only.
  f.check.mockRejectedValue(new Error('Access token expired mid-flight'))
  const result = { content: [{ type: 'text' as const, text: 'finished after rotation' }] }
  await expect(f.ops.complete(scope, proof, result)).resolves.toEqual({ ok: true })
  // Once caller refreshes and authorize passes again, readResult delivers the completed result.
  f.check.mockResolvedValue(undefined)
  expect(await f.ops.readResult(f.session, 'midflight-rotate', { grantId: 'g' })).toMatchObject({ status: 'completed', result })
})
