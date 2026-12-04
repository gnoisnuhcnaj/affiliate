import { expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { iamOrganizations, iamApplications, workspaces } from '@/db/schema'
import { reserveAgentAttempt } from '@/lib/agent-auth/rate-limit'
it('persists bounded counters per workspace/client/action and resets after the window', async () => {
  const db = await createTestDb(), now = Date.now()
  await db.insert(iamOrganizations).values([{ id: 'rate-a', name: 'A' }, { id: 'rate-b', name: 'B' }])
  await db.insert(iamApplications).values({ id: 'rate-app', name: 'Test' })
  await db.insert(workspaces).values([{ id: 'rate-wa', organizationId: 'rate-a', applicationId: 'rate-app', name: 'A' }, { id: 'rate-wb', organizationId: 'rate-b', applicationId: 'rate-app', name: 'B' }])
  await db.transaction(async tx => {
    for (let i = 0; i < 10; i++) expect(await reserveAgentAttempt(tx, 'rate-wa', 'registered-client', 'consent', now)).toBe(true)
    expect(await reserveAgentAttempt(tx, 'rate-wa', 'registered-client', 'consent', now)).toBe(false)
    expect(await reserveAgentAttempt(tx, 'rate-wb', 'registered-client', 'consent', now)).toBe(true)
    expect(await reserveAgentAttempt(tx, 'rate-wa', 'registered-client', 'token', now)).toBe(true)
    expect(await reserveAgentAttempt(tx, 'rate-wa', 'registered-client', 'consent', now + 60_000)).toBe(true)
  })
})
