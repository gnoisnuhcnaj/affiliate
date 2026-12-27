import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import type { DbConnection } from '@/db'
import { iamApplications, iamOrganizations, nativeMobileJobs, workspaceBridges, workspaces } from '@/db/schema'
import { FileCommandStore } from '@/connector/core/command-store'
import { createNativeConnectorClient } from '@/connector/core/native-connector-client'
import { createNativeControlRunner, createNativeHostLock, isNativeHostLocked } from '@/connector/core/native-control-host'
import { handleNativeConnectorRequest } from '@/lib/agent-mcp/native-connector-http'
import { createNativeDbOperations } from '@/lib/workspaces/native-mobile-db'
import { createTestDb } from './helpers/test-db'

const scope = { workspaceId: 'ws-pulih', bridgeId: 'pc-pulih', generation: 1 }
const authority = { grantId: 'g' }
const tap = (x: number) => ({ name: 'mobile_click', arguments: { device: 'HP-A', x } })
const roots: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

it('works again by itself after the PC dies in the middle of a command, and never repeats that command', async () => {
  vi.stubEnv('CREDENTIALS_SECRET', 'disposable-recovery-test')
  const db = await createTestDb()
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Test' })
  await db.insert(iamApplications).values({ id: 'app', name: 'Test' })
  await db.insert(workspaces).values({ id: scope.workspaceId, organizationId: 'org', applicationId: 'app', name: 'Test' })
  await db.insert(workspaceBridges).values({ id: scope.bridgeId, workspaceId: scope.workspaceId, name: 'PC', hostId: 'host', credentialHash: 'a'.repeat(64) })
  let passed = 0
  const server = createNativeDbOperations({
    scope,
    now: () => Date.now() + passed,
    authorize: async () => {},
    transaction: (run) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.workspace_id', ${scope.workspaceId}, true)`)
        return run(tx as DbConnection)
      }),
  })
  const root = await mkdtemp(path.join(tmpdir(), 'pulih-'))
  roots.push(root)

  const phoneTaps: unknown[] = []
  /** One run of the PC app. `dies` cuts the power right after the phone was tapped. */
  function startApp(dies = false) {
    const client = createNativeConnectorClient({
      endpoint: 'https://example.test/native',
      credential: 'test',
      binding: scope,
      fetch: async (url, init) => handleNativeConnectorRequest(new Request(url, init), { verify: async () => scope, ...server }),
    })
    return createNativeControlRunner({
      client,
      store: new FileCommandStore(path.join(root, 'receipts')),
      lock: createNativeHostLock(root),
      authorizeResources: async () => {},
      transport: {
        listTools: async () => [{ name: 'mobile_click', inputSchema: { type: 'object' } }],
        callTool: async (_name, args, authorize) => {
          await authorize({ tool: { name: 'mobile_click', inputSchema: { type: 'object' } }, arguments: args })
          phoneTaps.push(args.x)
          if (dies) throw new Error('power cut')
          return { content: [{ type: 'text', text: 'ok' }] }
        },
      },
    })
  }
  const signal = new AbortController().signal

  const first = startApp(true)
  await server.enqueue(await first.start(signal), 'satu', tap(1), authority)
  await expect(first.runOnce(signal)).rejects.toThrow('power cut')

  // Back on after a minute: the tap could still be in progress, so the phone is left alone.
  passed = 60_000
  expect(await isNativeHostLocked(root, Date.now() + passed)).toBe(true)

  passed = 160_000
  expect(await isNativeHostLocked(root, Date.now() + passed)).toBe(false)
  const second = startApp()
  const session = await second.start(signal)
  await server.enqueue(session, 'dua', tap(2), authority)
  expect(await second.runOnce(signal)).toMatchObject({ status: 'acknowledged' })
  expect(await second.runOnce(signal)).toMatchObject({ status: 'idle' })
  expect(await server.readResult(session, 'dua', authority)).toMatchObject({ status: 'completed' })

  expect(phoneTaps).toEqual([1, 2])
  const [lost] = await db.select().from(nativeMobileJobs).where(eq(nativeMobileJobs.operationId, 'satu'))
  expect(lost.status).toBe('unknown')
})
