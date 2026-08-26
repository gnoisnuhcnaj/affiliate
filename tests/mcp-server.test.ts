import { beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { createTestDb } from './helpers/test-db'
import { accounts, collections, hunts, tasks } from '@/db/schema'
import { handleMcpPost } from '@/lib/mcp-server'

beforeAll(() => {
  process.env.S3_PUBLIC_URL ??= 'https://cdn.example.com'
})

const JSON_HEADERS = {
  accept: 'application/json, text/event-stream',
  'content-type': 'application/json',
}

function rpcRequest(body: unknown): Request {
  return new Request('http://localhost/api/mcp', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  })
}

async function callTool(db: Awaited<ReturnType<typeof createTestDb>>, name: string, args: Record<string, unknown> = {}) {
  const res = await handleMcpPost(
    rpcRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    db,
  )
  expect(res.status).toBe(200)
  const body = await res.json()
  return body.result
}

async function seedAssignedTask(db: Awaited<ReturnType<typeof createTestDb>>) {
  const collectionId = nanoid()
  await db.insert(collections).values({ id: collectionId, name: 'Outfit A', captionTemplate: 'Nice! {link}' })
  const accountId = nanoid()
  await db.insert(accounts).values({ id: accountId, username: 'agent.one', dailyLimit: 50 })
  const huntId = nanoid()
  await db.insert(hunts).values({ id: huntId, postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
  const taskId = nanoid()
  await db.insert(tasks).values({ id: taskId, collectionId, huntId, status: 'assigned', accountId })
  return taskId
}

describe('handleMcpPost — protocol layer', () => {
  it('answers initialize with server info and tool capability', async () => {
    const db = await createTestDb()
    const res = await handleMcpPost(
      rpcRequest({
        jsonrpc: '2.0',
        id: 0,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
      }),
      db,
    )
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = await res.json()
    expect(body.result.serverInfo.name).toBe('affiliate-livougroup')
    expect(body.result.capabilities.tools).toBeDefined()
  })

  it('lists all eleven tools with JSON Schema inputs', async () => {
    const db = await createTestDb()
    // Two consecutive calls: the stateless transport must NOT be reused
    // (the SDK throws on second use if wiring were wrong).
    for (let i = 0; i < 2; i++) {
      const res = await handleMcpPost(rpcRequest({ jsonrpc: '2.0', id: i + 1, method: 'tools/list' }), db)
      const body = await res.json()
      const names = body.result.tools.map((t: { name: string }) => t.name)
      expect(names).toEqual([
        'heartbeat',
        'fetchTasks',
        'claimTask',
        'attachFailureScreenshot',
        'failTask',
        'reportPosting',
        'reportHunt',
        'listContentPhotos',
        'getTrackerSummary',
        'listUnggahanMetricsQueue',
        'reportUnggahanMetrics',
      ])
      for (const tool of body.result.tools) {
        expect(tool.inputSchema.type).toBe('object')
      }
    }
  })

  it('rejects requests without the dual Accept header (406)', async () => {
    const db = await createTestDb()
    const res = await handleMcpPost(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      db,
    )
    expect(res.status).toBe(406)
  })

  it('returns a clean JSON-RPC error for malformed bodies', async () => {
    const db = await createTestDb()
    const res = await handleMcpPost(
      new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: 'not-json-at-all',
      }),
      db,
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.jsonrpc).toBe('2.0')
    expect(body.error).toBeDefined()
  })

  it('unknown tool name comes back as an isError result', async () => {
    const db = await createTestDb()
    const result = await callTool(db, 'nope')
    expect(result.isError).toBe(true)
  })
})

describe('handleMcpPost — tools against a real PGlite', () => {
  it('heartbeat succeeds over the wire', async () => {
    const db = await createTestDb()
    const result = await callTool(db, 'heartbeat')
    expect(result.isError).toBeFalsy()
    expect(JSON.parse(result.content[0].text)).toEqual({ ok: true })
  })

  it('reportPosting mutates the database through the full stack', async () => {
    const db = await createTestDb()
    const taskId = await seedAssignedTask(db)

    const result = await callTool(db, 'reportPosting', {
      taskId,
      commentPermalink: 'https://threads.net/@agent/comment/1',
      captionUsed: 'cap',
      postedAt: '2026-08-13T14:00:00+07:00',
    })
    expect(result.isError).toBeFalsy()

    const row = (await db.select().from(tasks).where(eq(tasks.id, taskId)))[0]
    expect(row.status).toBe('done')
  })

  it('getTrackerSummary returns the summary shape', async () => {
    const db = await createTestDb()
    await seedAssignedTask(db)
    const result = await callTool(db, 'getTrackerSummary')
    const summary = JSON.parse(result.content[0].text)
    expect(summary.tasksByStatus.assigned).toBe(1)
    expect(summary.accounts[0].username).toBe('agent.one')
    expect(Array.isArray(summary.recentPostings)).toBe(true)
  })
})
