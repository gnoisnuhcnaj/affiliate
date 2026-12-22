import { pruneAgentEphemeralSecrets } from '@/lib/agent-auth/cleanup'
import { registerAgentClient, beginAgentConsent, decideAgentConsent } from '@/lib/agent-auth/consent'
import { createAgentTokenFamily, rotateAgentRefreshToken } from '@/lib/agent-auth/refresh-tokens'
import { createHash } from 'node:crypto'
import { issueAgentAuthorizationCode, exchangeAgentAuthorizationCode } from '@/lib/agent-auth/authorization-codes'
import { afterEach, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { iamOrganizations, iamApplications, iamIdentities, iamMemberships, iamGrants, iamPrincipalMappings, teamMembers, workspaces, workspaceMembers, workspaceBridges, workspaceDevices, agentDelegationDevices, agentDelegations, agentAccessTokens, agentAuthorizationCodes } from '@/db/schema'
import { issueDelegatedAccessToken, readDevicesWithAccessToken, withAgentAccessToken } from '@/lib/agent-auth/access-tokens'
import { AGENT_ACCESS_TTL_MS, AGENT_CONTROL_DEFAULT_TTL_MS, AGENT_CONTROL_SCOPE, AGENT_CONTROL_TTL_MS, AGENT_NEVER_EXPIRES_AT, agentControlResource } from '@/lib/agent-auth/contract'
import { createAgentDelegation, readDelegatedDevices, revokeAgentDelegation } from '@/lib/agent-auth/delegations'
afterEach(() => vi.unstubAllEnvs())
it('persists only approved same-workspace devices and rechecks grants/revocation on reads', async () => {
  vi.stubEnv('CREDENTIALS_SECRET', 'synthetic-agent-consent-encryption')
  const db = await createTestDb(), now = Date.now()
  await db.insert(iamOrganizations).values([{ id: 'company-a', name: 'A' }, { id: 'company-b', name: 'B' }])
  await db.insert(iamApplications).values({ id: 'test-app', name: 'Test' })
  await db.insert(iamIdentities).values({ id: 'identity-a', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000001', realm: 'staff', username: 'staff-a', email: 'synthetic@example.test', state: 'provisioned' })
  await db.insert(teamMembers).values({ id: 'staff-a', name: 'Synthetic', type: 'human', status: 'active', pagePermissions: { '/accounts': 'view' } })
  await db.insert(iamMemberships).values({ organizationId: 'company-a', identityId: 'identity-a', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: 'company-a', identityId: 'identity-a', applicationId: 'test-app' })
  await db.insert(iamPrincipalMappings).values({ id: 'mapping-a', organizationId: 'company-a', applicationId: 'test-app', identityId: 'identity-a', realm: 'staff', staffId: 'staff-a' })
  await db.insert(workspaces).values([{ id: 'workspace-a', organizationId: 'company-a', applicationId: 'test-app', name: 'A' }, { id: 'workspace-b', organizationId: 'company-b', applicationId: 'test-app', name: 'B' }])
  await db.insert(workspaceMembers).values({ workspaceId: 'workspace-a', organizationId: 'company-a', applicationId: 'test-app', identityId: 'identity-a', mappingId: 'mapping-a' })
  await db.insert(workspaceBridges).values([{ id: 'bridge-a', workspaceId: 'workspace-a', name: 'A', hostId: 'host-a' }, { id: 'bridge-b', workspaceId: 'workspace-b', name: 'B', hostId: 'host-b' }])
  await db.insert(workspaceDevices).values([{ id: 'device-a', workspaceId: 'workspace-a', bridgeId: 'bridge-a', serial: 'PRIVATE-A', name: 'A', state: 'device', lastSeenAt: new Date(now).toISOString() }, { id: 'device-b', workspaceId: 'workspace-b', bridgeId: 'bridge-b', serial: 'PRIVATE-B', name: 'B' }])
  const principal = { identityId: 'identity-a', issuer: 'https://auth.example.test/auth/v1', subject: '00000000-0000-4000-8000-000000000001', staffId: 'staff-a', applicationId: 'test-app', realm: 'staff' as const }
  await db.update(teamMembers).set({ pagePermissions: { '/accounts': 'manage' } }).where(eq(teamMembers.id, 'staff-a'))
  await registerAgentClient(db, principal, 'workspace-a', { id: 'synthetic-client', name: 'Synthetic client', redirectUris: ['http://127.0.0.1/callback'] })
  await db.update(teamMembers).set({ pagePermissions: { '/accounts': 'view' } }).where(eq(teamMembers.id, 'staff-a'))
  const input = { clientId: 'synthetic-client', deviceIds: ['device-a'], expiresAt: new Date(now + 60_000).toISOString() }
  await expect(createAgentDelegation(db, principal, 'workspace-a', 'https://example.test', { ...input, deviceIds: ['device-b'] }, now)).rejects.toThrow()
  const grant = await createAgentDelegation(db, principal, 'workspace-a', 'https://example.test', input, now)
  expect(await readDelegatedDevices(db, principal, 'workspace-a', grant.id, 'https://example.test', now)).toEqual([{ deviceId: 'device-a', name: 'A', online: true }])
  await expect(db.insert(agentDelegationDevices).values({ workspaceId: 'workspace-a', delegationId: grant.id, deviceId: 'device-b' })).rejects.toThrow()
  await expect(readDelegatedDevices(db, principal, 'workspace-b', grant.id, 'https://example.test', now)).rejects.toThrow()
  await expect(readDelegatedDevices(db, principal, 'workspace-a', grant.id, 'https://other.test', now)).rejects.toThrow()
  await db.update(iamGrants).set({ active: false }).where(eq(iamGrants.identityId, 'identity-a'))
  await expect(readDelegatedDevices(db, principal, 'workspace-a', grant.id, 'https://example.test', now)).rejects.toThrow()
  await db.update(iamGrants).set({ active: true }).where(eq(iamGrants.identityId, 'identity-a'))
  const verifier = 'synthetic-verifier-'.repeat(4)
  const registered = { id: 'synthetic-client', active: true, redirectUris: ['http://127.0.0.1/callback'] }
  const authorization = { response_type: 'code' as const, client_id: registered.id, redirect_uri: 'http://127.0.0.1:54321/callback', resource: 'https://example.test/api/agent-mcp', scope: 'devices:read' as const, state: 'synthetic-state', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' as const }
  await expect(registerAgentClient(db, principal, 'workspace-a', { ...registered, name: 'Synthetic client' })).rejects.toThrow()
  await db.update(teamMembers).set({ pagePermissions: { '/accounts': 'manage' } }).where(eq(teamMembers.id, 'staff-a'))
  const consent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', authorization, now)
  await expect(decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: consent.id, confirmation: 'x'.repeat(43), decision: 'approved', deviceIds: ['device-a'] }, now)).rejects.toThrow()
  const approved = await decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['device-a'] }, now)
  expect(approved.decision).toBe('approved')
  await expect(decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['device-a'] }, now)).rejects.toThrow()
  const expiredConsent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', authorization, now)
  await expect(decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: expiredConsent.id, confirmation: expiredConsent.confirmation, decision: 'approved', deviceIds: ['device-a'] }, now + 300_000)).rejects.toThrow()
  await expect(beginAgentConsent(db, principal, 'workspace-b', 'https://example.test', authorization, now)).rejects.toThrow()
  const deniedRequest = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', authorization, now)
  const beforeDeny = (await db.select().from(agentDelegations)).length
  expect((await decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: deniedRequest.id, confirmation: deniedRequest.confirmation, decision: 'denied' }, now)).decision).toBe('denied')
  expect((await db.select().from(agentDelegations)).length).toBe(beforeDeny)
  const issued = await issueAgentAuthorizationCode(db, principal, 'workspace-a', grant.id, 'https://example.test', registered, authorization, now)
  expect(JSON.stringify(await db.select().from(agentAuthorizationCodes))).not.toContain(issued.code)
  const exchange = { code: issued.code, clientId: registered.id, redirectUri: authorization.redirect_uri, resource: authorization.resource, codeVerifier: verifier }
  for (const changed of [{ codeVerifier: verifier + 'wrong' }, { redirectUri: 'http://127.0.0.1:54322/callback' }, { resource: 'https://other.test/api/agent-mcp' }]) await expect(exchangeAgentAuthorizationCode(db, principal, 'workspace-a', 'https://example.test', registered, { ...exchange, ...changed }, now)).rejects.toThrow()
  const exchanged = await exchangeAgentAuthorizationCode(db, principal, 'workspace-a', 'https://example.test', registered, exchange, now)
  expect(exchanged.accessToken).toMatch(/^agt1_/)
  await expect(exchangeAgentAuthorizationCode(db, principal, 'workspace-a', 'https://example.test', registered, exchange, now)).rejects.toThrow()
  const concurrentCode = await issueAgentAuthorizationCode(db, principal, 'workspace-a', grant.id, 'https://example.test', registered, authorization, now)
  const attempts = await Promise.allSettled([1, 2].map(() => exchangeAgentAuthorizationCode(db, principal, 'workspace-a', 'https://example.test', registered, { ...exchange, code: concurrentCode.code }, now)))
  expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(attempts.filter(result => result.status === 'rejected')).toHaveLength(1)
  const familyTokens = await createAgentTokenFamily(db, principal, 'workspace-a', grant.id, 'https://example.test', now)
  await expect(rotateAgentRefreshToken(db, principal, 'workspace-a', 'wrong-client', familyTokens.refreshToken, 'https://example.test', now)).rejects.toThrow()
  const rotated = await rotateAgentRefreshToken(db, principal, 'workspace-a', registered.id, familyTokens.refreshToken, 'https://example.test', now)
  expect(rotated.refreshToken).not.toBe(familyTokens.refreshToken)
  expect(await readDevicesWithAccessToken(db, principal, 'workspace-a', rotated.accessToken, 'https://example.test', now)).toHaveLength(1)
  await expect(rotateAgentRefreshToken(db, principal, 'workspace-a', registered.id, familyTokens.refreshToken, 'https://example.test', now)).rejects.toThrow()
  await expect(readDevicesWithAccessToken(db, principal, 'workspace-a', rotated.accessToken, 'https://example.test', now)).rejects.toThrow()
  await expect(rotateAgentRefreshToken(db, principal, 'workspace-a', registered.id, rotated.refreshToken, 'https://example.test', now)).rejects.toThrow()
  const racingFamily = await createAgentTokenFamily(db, principal, 'workspace-a', grant.id, 'https://example.test', now)
  const refreshRace = await Promise.allSettled([1, 2].map(() => rotateAgentRefreshToken(db, principal, 'workspace-a', registered.id, racingFamily.refreshToken, 'https://example.test', now)))
  expect(refreshRace.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  const raceWinner = refreshRace.find(result => result.status === 'fulfilled')
  if (raceWinner?.status !== 'fulfilled') throw new Error('Expected one refresh winner')
  await expect(readDevicesWithAccessToken(db, principal, 'workspace-a', raceWinner.value.accessToken, 'https://example.test', now)).rejects.toThrow()
  const credential = await issueDelegatedAccessToken(db, principal, 'workspace-a', grant.id, 'https://example.test', now)
  expect(JSON.stringify(await db.select().from(agentAccessTokens))).not.toContain(credential.accessToken)
  expect(await readDevicesWithAccessToken(db, principal, 'workspace-a', credential.accessToken, 'https://example.test', now)).toEqual([{ deviceId: 'device-a', name: 'A', online: true }])
  await expect(readDevicesWithAccessToken(db, principal, 'workspace-b', credential.accessToken, 'https://example.test', now)).rejects.toThrow()
  await expect(readDevicesWithAccessToken(db, principal, 'workspace-a', credential.accessToken, 'https://example.test', now + 60_000)).rejects.toThrow()
  await revokeAgentDelegation(db, principal, 'workspace-a', grant.id, now)
  await expect(readDevicesWithAccessToken(db, principal, 'workspace-a', credential.accessToken, 'https://example.test', now)).rejects.toThrow()
  await expect(readDelegatedDevices(db, principal, 'workspace-a', grant.id, 'https://example.test', now)).rejects.toThrow()
  expect((await db.select().from(agentDelegations).where(eq(agentDelegations.id, grant.id)))[0].revokedAt).toBe(new Date(now).toISOString())
  const pruned = await pruneAgentEphemeralSecrets(db, 'workspace-a', now + 300_001)
  expect(pruned.expiredConsents).toBeGreaterThan(0)
  expect(pruned.expiredCodes).toBeGreaterThan(0)

  // Control delegations require Founder or explicit canManageDeviceConnections grant, and support 30d default, bounded up to 90d, and explicit never-expiring sentinel with strictly 1 device.
  const controlAuth = { ...authorization, resource: agentControlResource('https://example.test'), scope: AGENT_CONTROL_SCOPE }
  const defaultControlConsent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', controlAuth, now, AGENT_CONTROL_SCOPE)
  await expect(decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: defaultControlConsent.id, confirmation: defaultControlConsent.confirmation, decision: 'approved', deviceIds: ['device-a'] }, now, AGENT_CONTROL_SCOPE)).rejects.toThrow(/koneksi perangkat/)
  await db.update(teamMembers).set({ accountLevel: 'admin', canManageDeviceConnections: true }).where(eq(teamMembers.id, 'staff-a'))
  const defaultControlDecision = await decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: defaultControlConsent.id, confirmation: defaultControlConsent.confirmation, decision: 'approved', deviceIds: ['device-a'] }, now, AGENT_CONTROL_SCOPE)
  if (defaultControlDecision.decision !== 'approved') throw new Error('Expected default control approval')
  const [defaultControlGrant] = await db.select().from(agentDelegations).where(eq(agentDelegations.id, defaultControlDecision.delegationId))
  expect(defaultControlGrant.expiresAt).toBe(new Date(now + AGENT_CONTROL_DEFAULT_TTL_MS).toISOString())

  const ninetyDayConsent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', controlAuth, now, AGENT_CONTROL_SCOPE)
  const ninetyDayExpiry = new Date(now + AGENT_CONTROL_TTL_MS).toISOString()
  const ninetyDayDecision = await decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: ninetyDayConsent.id, confirmation: ninetyDayConsent.confirmation, decision: 'approved', deviceIds: ['device-a'], expiresAt: ninetyDayExpiry }, now, AGENT_CONTROL_SCOPE)
  if (ninetyDayDecision.decision !== 'approved') throw new Error('Expected 90d control approval')
  const [ninetyDayGrant] = await db.select().from(agentDelegations).where(eq(agentDelegations.id, ninetyDayDecision.delegationId))
  expect(ninetyDayGrant.expiresAt).toBe(ninetyDayExpiry)

  const overLimitConsent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', controlAuth, now, AGENT_CONTROL_SCOPE)
  await expect(decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: overLimitConsent.id, confirmation: overLimitConsent.confirmation, decision: 'approved', deviceIds: ['device-a'], expiresAt: new Date(now + AGENT_CONTROL_TTL_MS + 1000).toISOString() }, now, AGENT_CONTROL_SCOPE)).rejects.toThrow(/expiry/)

  const arbitraryFarConsent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', controlAuth, now, AGENT_CONTROL_SCOPE)
  await expect(decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: arbitraryFarConsent.id, confirmation: arbitraryFarConsent.confirmation, decision: 'approved', deviceIds: ['device-a'], expiresAt: '2050-01-01T00:00:00.000Z' }, now, AGENT_CONTROL_SCOPE)).rejects.toThrow(/expiry/)

  // Explicit never-expiring delegation keeps 15m short-lived access tokens while refresh rotation survives across years until revoked.
  const neverConsent = await beginAgentConsent(db, principal, 'workspace-a', 'https://example.test', controlAuth, now, AGENT_CONTROL_SCOPE)
  const neverDecision = await decideAgentConsent(db, principal, 'workspace-a', 'https://example.test', { id: neverConsent.id, confirmation: neverConsent.confirmation, decision: 'approved', deviceIds: ['device-a'], expiresAt: AGENT_NEVER_EXPIRES_AT }, now, AGENT_CONTROL_SCOPE)
  if (neverDecision.decision !== 'approved') throw new Error('Expected never-expiring control approval')
  const [neverGrant] = await db.select().from(agentDelegations).where(eq(agentDelegations.id, neverDecision.delegationId))
  expect(neverGrant.expiresAt).toBe(AGENT_NEVER_EXPIRES_AT)

  const neverTokens = await createAgentTokenFamily(db, principal, 'workspace-a', neverGrant.id, 'https://example.test', now, AGENT_CONTROL_SCOPE)
  expect(neverTokens.expiresAt).toBe(new Date(now + AGENT_ACCESS_TTL_MS).toISOString())

  const oneYearLater = now + 365 * 24 * 60 * 60_000
  const rotatedYearLater = await rotateAgentRefreshToken(db, principal, 'workspace-a', registered.id, neverTokens.refreshToken, 'https://example.test', oneYearLater, AGENT_CONTROL_SCOPE)
  expect(rotatedYearLater.expiresAt).toBe(new Date(oneYearLater + AGENT_ACCESS_TTL_MS).toISOString())
  await expect(withAgentAccessToken(db, principal, 'workspace-a', rotatedYearLater.accessToken, 'https://example.test', oneYearLater, AGENT_CONTROL_SCOPE, async (_tx, _id, devices) => devices)).resolves.toHaveLength(1)

  await revokeAgentDelegation(db, principal, 'workspace-a', neverGrant.id, oneYearLater)
  await expect(rotateAgentRefreshToken(db, principal, 'workspace-a', registered.id, rotatedYearLater.refreshToken, 'https://example.test', oneYearLater + 1000, AGENT_CONTROL_SCOPE)).rejects.toThrow()
  await expect(withAgentAccessToken(db, principal, 'workspace-a', rotatedYearLater.accessToken, 'https://example.test', oneYearLater + 1000, AGENT_CONTROL_SCOPE, async (_tx, _id, devices) => devices)).rejects.toThrow()
})
