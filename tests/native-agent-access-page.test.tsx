import type { ReactElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({ enabled: false, hasSession: true, pending: true }))
const manage = vi.hoisted(() => vi.fn(async () => ({})))
const sessionDb = vi.hoisted(() => ({ select: () => ({ from: () => ({ where: async () => [{ name: 'Office fixture' }] }) }) }))

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'synthetic-session' }), has: () => fixture.pending }) }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') } }))
vi.mock('@/db', () => ({ getDbOrThrow: async () => sessionDb }))
vi.mock('@/lib/page-access', () => ({ requirePageAccess: async () => ({}) }))
vi.mock('@/lib/agent-mcp/native-control-policy', () => ({ nativeControlConfigured: () => fixture.enabled }))
vi.mock('@/lib/agent-mcp/native-control-runtime', () => ({ getNativeControlRuntime: async () => ({ binding: { workspaceId: 'office', origin: 'https://example.test' } }) }))
vi.mock('@/lib/workspaces/session', () => ({ resolveWorkspaceSession: async () => fixture.hasSession ? { principal: { identityId: 'verified' } } : null }))
vi.mock('@/lib/workspaces/access', () => ({ requireWorkspacePermission: manage }))

import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { NativeAgentAccess } from '@/components/native-agent-access'
import Page from '@/app/(app)/agent-access/native/page'

afterEach(() => {
  fixture.enabled = false
  fixture.hasSession = true
  fixture.pending = true
  vi.clearAllMocks()
})

it('hides the page when native control is disabled or the bound user session is missing', async () => {
  await expect(Page()).rejects.toThrow('NOT_FOUND')
  fixture.enabled = true
  fixture.hasSession = false
  await expect(Page()).rejects.toThrow('NOT_FOUND')
})

it('renders AgentConsentFlow directly when a native pending OAuth cookie is present', async () => {
  fixture.enabled = true
  fixture.pending = true
  const page = await Page() as ReactElement<{ children: ReactElement<{ endpoint: string; controlKind: string }> }>
  expect(manage).toHaveBeenCalledWith(sessionDb, { identityId: 'verified' }, 'office', '/accounts', 'manage')
  expect(page.props.children.type).toBe(AgentConsentFlow)
  expect(page.props.children.props).toMatchObject({
    endpoint: '/api/agent-mcp/native/auth/office',
    controlKind: 'native',
  })
})

it('renders NativeAgentAccess with server-bound workspaceId and mcpUrl when no pending cookie is present', async () => {
  fixture.enabled = true
  fixture.pending = false
  const page = await Page() as ReactElement<{ children: [ReactElement, ReactElement<{ workspaceId: string; mcpUrl: string; pendingConsent: boolean }>] }>
  expect(manage).toHaveBeenCalledWith(sessionDb, { identityId: 'verified' }, 'office', '/accounts', 'manage')
  const nativeAccess = page.props.children[1]
  expect(nativeAccess.type).toBe(NativeAgentAccess)
  expect(nativeAccess.props).toMatchObject({
    workspaceId: 'office',
    mcpUrl: 'https://example.test/api/agent-mcp/native',
    pendingConsent: false,
  })
})
