import { beforeEach, expect, it, vi } from 'vitest'
import type { DbConnection } from '@/db'
import { iamApplications, iamOrganizations, mobileFlowRuns, workspaceBridges, workspaceDevices, workspaces } from '@/db/schema'
import { handleNativeMobileMcp } from '@/lib/agent-mcp/native-server'
import { createLearningTapGuard } from '@/lib/agent-mcp/native-tap-guard'
import { createTestDb } from './helpers/test-db'

const WS = 'ws-guard'
let db: DbConnection

/** A composer: page container, publish button with its text inside, and a save button. */
const SCREEN = JSON.stringify([
  { type: 'FrameLayout', text: '', label: 'Posting video', identifier: 'root', coordinates: { x: 0, y: 0, width: 1080, height: 2400 } },
  { type: 'Button', text: '', label: '', identifier: 'com.shopee.id.dfpluginshopee16:id/btn_post', coordinates: { x: 40, y: 2200, width: 1000, height: 140 } },
  { type: 'TextView', text: 'Posting', label: '', identifier: '', coordinates: { x: 480, y: 2240, width: 120, height: 60 } },
  { type: 'TextView', text: 'Simpan', label: '', identifier: '', coordinates: { x: 40, y: 600, width: 200, height: 80 } },
])

beforeEach(async () => {
  db = (await createTestDb()) as unknown as DbConnection
  await db.insert(iamOrganizations).values({ id: 'org', name: 'Org' })
  await db.insert(iamApplications).values({ id: 'app', name: 'App' })
  await db.insert(workspaces).values({ id: WS, organizationId: 'org', applicationId: 'app', name: 'Kantor' })
  await db.insert(workspaceBridges).values({ id: 'B'.repeat(21), workspaceId: WS, name: 'PC', hostId: 'h', credentialHash: 'x' })
  await db.insert(workspaceDevices).values({
    id: 'hp', workspaceId: WS, bridgeId: 'B'.repeat(21), serial: 'SERIAL', name: 'HP', state: 'device',
  })
})

const lesson = (kind: string, status = 'running') =>
  db.insert(mobileFlowRuns).values({
    id: 'lesson', workspaceId: WS, deviceId: 'hp', platform: 'shopee', kind, mode: 'learn', status, steps: [], actor: 'Claude',
  })

/** Sends one tool call through the real server handler and returns what reached the phone. */
async function send(name: string, args: Record<string, unknown>, screen = SCREEN) {
  const sent: string[] = []
  const transport = {
    listTools: async () => [],
    callTool: async (tool: string, input: Record<string, unknown>) => {
      sent.push(`${tool}@${String(input.x ?? '')}`)
      return { content: [{ type: 'text' as const, text: tool === 'mobile_list_elements_on_screen' ? screen : 'ok' }] }
    },
  }
  const identities: (string | number)[] = []
  const response = await handleNativeMobileMcp(
    new Request('https://x.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: { device: 'SERIAL', ...args } } }),
    }),
    {
      verify: async () => ({}),
      transport,
      authorize: async () => {},
      invocationTransport: (_principal, invocation) => {
        identities.push(invocation.requestId)
        return transport
      },
      guard: createLearningTapGuard({ appDb: db, workspaceId: WS }),
    },
  )
  const { result } = (await response.json()) as { result: { isError?: boolean; content: { text: string }[] } }
  return { sent, identities, refused: result.isError === true, message: result.content[0].text }
}

const TAP = 'mobile_click_on_screen_at_coordinates'

it('stops an agent that is learning to upload from pressing Posting, wherever it hits the button', async () => {
  await lesson('upload_post')
  for (const x of [540, 80]) {
    const tap = await send(TAP, { x, y: 2270 })
    expect(tap.refused).toBe(true)
    expect(tap.message).toMatch(/would press "post/)
    expect(tap.sent).toEqual(['mobile_list_elements_on_screen@'])
  }
  expect((await send('mobile_long_press_on_screen_at_coordinates', { x: 540, y: 2270 })).refused).toBe(true)
})

it('lets ordinary taps through under their own identity', async () => {
  await lesson('upload_post')
  const tap = await send(TAP, { x: 100, y: 640 })
  expect(tap).toMatchObject({ refused: false, sent: ['mobile_list_elements_on_screen@', `${TAP}@100`] })
  expect(tap.identities).toEqual(['7:screen', 7])
})

it('is stricter while learning to read numbers', async () => {
  await lesson('read_metrics')
  expect((await send(TAP, { x: 100, y: 640 })).message).toMatch(/"simpan"/)
})

it('refuses to tap blind, and stays out of the way when nobody is learning', async () => {
  await lesson('upload_post')
  const blind = vi.fn(async () => ({ isError: true, content: [] }))
  const guard = createLearningTapGuard({ appDb: db, workspaceId: WS })
  expect(await guard(TAP, { device: 'SERIAL', x: 1, y: 1 }, blind)).toMatch(/could not be read/)
  await db.update(mobileFlowRuns).set({ status: 'passed' })
  const free = await send(TAP, { x: 540, y: 2270 })
  expect(free).toMatchObject({ refused: false, sent: [`${TAP}@540`] })
})
