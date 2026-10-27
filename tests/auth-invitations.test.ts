import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createTestDb } from './helpers/test-db'
import { creators, creatorPortalProfiles, iamApplications, iamGrants, iamIdentities, iamInvitations, iamMemberships, iamOrganizations, iamPrincipalMappings, iamProvisionOperations, teamMembers } from '@/db/schema'
import { claimInvitation, createInvitation, invitationStatus } from '@/lib/auth/invitations'
import { exchangeInvitationToken, revokeInvitationRecord } from '@/lib/auth/invitation-store'
import { completeRecovery, startRecovery, verifyRecoveryCode } from '@/lib/auth/recovery'
import { updateTeamMember } from '@/lib/api-team'

let db: Awaited<ReturnType<typeof createTestDb>>
const config = { provider: 'supabase' as const, url: 'https://auth.example.test', issuer: 'https://auth.example.test/auth/v1', publicKey: 'sb_publishable_test', adminKey: 'sb_secret_test', organizationId: 'company', applicationId: 'affiliate', appOrigin: 'https://affiliate.example.test' }
const ownerId = 'owner-staff'
const subject = '00000000-0000-4000-8000-000000000001'
const person = { firstName: 'Sam', lastName: 'Person', email: 'sam@example.test', password: 'synthetic-test-password' }
function provider(email = person.email) {
  let operationId = ''
  return {
    provisionInvited: vi.fn().mockImplementation(async (input: { operationId: string }) => { operationId = input.operationId; return { subject } }),
    inspectProvisionedUser: vi.fn().mockImplementation(async () => ({ subject, email, operationId, provisioningSource: 'invitation', emailOwnershipVerified: false })),
  }
}
async function invite(realm: 'staff' | 'creator' = 'staff') {
  const created = await createInvitation(db, config, { realm, inviterStaffId: ownerId })
  const exchange = await exchangeInvitationToken(db, created.token, config)
  if (!exchange) throw new Error('Expected valid exchange')
  return { ...created, exchange }
}
beforeEach(async () => {
  for (const [key, value] of Object.entries({ AUTH_SELF_SERVICE_ENABLED: 'false', CREDENTIALS_SECRET: 'synthetic-credentials-secret', SESSION_SECRET: 'synthetic-session-secret', AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: config.url, SUPABASE_AUTH_PUBLIC_KEY: config.publicKey, SUPABASE_AUTH_ADMIN_KEY: config.adminKey, AUTH_ORGANIZATION_ID: config.organizationId, AUTH_APPLICATION_ID: config.applicationId, AUTH_APP_ORIGIN: config.appOrigin })) vi.stubEnv(key, value)
  db = await createTestDb()
  await db.insert(teamMembers).values({ id: ownerId, name: 'Owner', type: 'human', status: 'active', username: 'owner', role: 'admin' })
  await db.insert(iamOrganizations).values({ id: config.organizationId, name: 'Company' })
  await db.insert(iamApplications).values({ id: config.applicationId, name: 'Affiliate' })
  await db.insert(iamIdentities).values({ id: 'owner-identity', issuer: config.issuer, subject: '00000000-0000-4000-8000-000000000002', realm: 'staff', username: 'owner', email: 'owner@example.test', state: 'provisioned' })
  await db.insert(iamMemberships).values({ organizationId: config.organizationId, identityId: 'owner-identity', role: 'owner' })
  await db.insert(iamGrants).values({ organizationId: config.organizationId, applicationId: config.applicationId, identityId: 'owner-identity' })
  await db.insert(iamPrincipalMappings).values({ id: 'owner-mapping', organizationId: config.organizationId, applicationId: config.applicationId, identityId: 'owner-identity', realm: 'staff', staffId: ownerId })
  await db.insert(iamProvisionOperations).values({ id: 'owner-operation', identityId: 'owner-identity', createdByStaffId: ownerId, state: 'provisioned', emailOwnershipConfirmed: true })
})
afterEach(() => vi.unstubAllEnvs())

describe('direct invitation activation without SMTP or email ownership proof', () => {
  it('activates Viewer immediately, but grants nothing during remote creation and keeps email unverified', async () => {
    const { invitation, exchange } = await invite()
    const remote = provider()
    remote.provisionInvited.mockImplementation(async (input: { operationId: string }) => {
      const [reservation] = await db.select().from(iamProvisionOperations).where(eq(iamProvisionOperations.id, input.operationId))
      expect(await db.select().from(iamGrants).where(eq(iamGrants.identityId, reservation.identityId))).toHaveLength(0)
      expect((await db.select().from(teamMembers).where(eq(teamMembers.username, 'samperson')))[0]).toMatchObject({ status: 'inactive', passwordHash: null })
      remote.inspectProvisionedUser.mockResolvedValue({ subject, email: person.email, operationId: input.operationId, provisioningSource: 'invitation', emailOwnershipVerified: false })
      return { subject }
    })
    const result = await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, remote)
    expect(result).toMatchObject({ state: 'completed', username: 'samperson', next: '/login' })
    expect((await db.select().from(teamMembers).where(eq(teamMembers.username, result.username)))[0]).toMatchObject({ status: 'active', role: 'viewer', passwordHash: null, canManageAffiliateLinks: false,
      pagePermissions: { '/': 'view', '/content': 'view', '/brand-product': 'view' } })
    expect((await db.select().from(iamProvisionOperations).where(eq(iamProvisionOperations.id, result.operationId)))[0]).toMatchObject({ state: 'provisioned', emailOwnershipConfirmed: false })
    expect(await db.select().from(iamGrants).where(eq(iamGrants.identityId, result.identityId))).toHaveLength(1)
    expect(await invitationStatus(db, config, exchange.token)).toMatchObject({ state: 'completed', username: 'samperson' })
  })

  it('finishes an old in-flight Staff reservation with no permission snapshot using safe defaults', async () => {
    const { invitation, exchange } = await invite()
    const remote = provider()
    const originalProvision = remote.provisionInvited.getMockImplementation()!
    remote.provisionInvited.mockImplementation(async input => {
      const result = await originalProvision(input)
      const [record] = await db.select().from(iamInvitations).where(eq(iamInvitations.id, invitation.id))
      const snapshot = JSON.parse(record.principalSnapshot!) as Record<string, unknown>
      delete snapshot.pagePermissions
      await db.update(iamInvitations).set({ principalSnapshot: JSON.stringify(snapshot) }).where(eq(iamInvitations.id, invitation.id))
      await db.update(teamMembers).set({ pagePermissions: null }).where(eq(teamMembers.username, 'samperson'))
      return result
    })
    const result = await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, remote)
    expect(result.state).toBe('completed')
    expect((await db.select().from(teamMembers).where(eq(teamMembers.username, 'samperson')))[0]).toMatchObject({
      status: 'active', pagePermissions: { '/': 'view', '/content': 'view', '/brand-product': 'view' },
    })
  })

  it('activates Creator only in its portal realm and assigns join date server-side', async () => {
    const { invitation, exchange } = await invite('creator')
    const result = await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, provider())
    const [mapping] = await db.select().from(iamPrincipalMappings).where(eq(iamPrincipalMappings.identityId, result.identityId))
    const [profile] = await db.select().from(creatorPortalProfiles).where(eq(creatorPortalProfiles.id, mapping.creatorProfileId!))
    const [creator] = await db.select().from(creators).where(eq(creators.id, profile.creatorId))
    expect(result).toMatchObject({ state: 'completed', next: '/creator-space/login' })
    expect(profile.archivedAt).toBeNull()
    expect(creator).toMatchObject({ archivedAt: null, firstName: 'Sam', lastName: 'Person', dateJoin: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(await db.select().from(iamGrants).where(eq(iamGrants.identityId, result.identityId))).toHaveLength(0)
  })

  it('accepts exactly one concurrent claim and never replays provider creation', async () => {
    const { invitation, exchange, token } = await invite()
    const second = await exchangeInvitationToken(db, token, config)
    const remote = provider()
    const outcomes = await Promise.allSettled([exchange.token, second!.token].map(claimToken => claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken }, remote)))
    expect(outcomes.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1)
    expect(remote.provisionInvited).toHaveBeenCalledOnce()
    await expect(claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, remote)).rejects.toThrow()
    expect(remote.provisionInvited).toHaveBeenCalledOnce()
  })

  it('keeps a known provider UUID after wrong provenance and blocks email recovery', async () => {
    const { invitation, exchange } = await invite()
    const remote = provider()
    remote.inspectProvisionedUser.mockResolvedValue({ subject, email: person.email, operationId: 'wrong-operation', provisioningSource: 'invitation', emailOwnershipVerified: false })
    const result = await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, remote)
    expect(result.state).toBe('uncertain')
    expect((await db.select().from(iamProvisionOperations).where(eq(iamProvisionOperations.id, result.operationId)))[0].remoteSubject).toBe(subject)
    expect(await db.select().from(iamGrants).where(eq(iamGrants.identityId, result.identityId))).toHaveLength(0)
  })

  it('does not activate an invitation revoked during provider creation', async () => {
    const { invitation, exchange } = await invite()
    const remote = provider()
    remote.provisionInvited.mockImplementation(async () => { await revokeInvitationRecord(db, config, invitation.id); return { subject } })
    const result = await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, remote)
    expect(result.state).toBe('uncertain')
    expect((await db.select().from(iamProvisionOperations).where(eq(iamProvisionOperations.id, result.operationId)))[0].remoteSubject).toBe(subject)
    expect(await db.select().from(iamGrants).where(eq(iamGrants.identityId, result.identityId))).toHaveLength(0)
    expect(await invitationStatus(db, config, exchange.token)).toBeNull()
  })

  it('cancels an already-inactive reserved Staff when archived during remote creation', async () => {
    const { invitation, exchange } = await invite()
    const remote = provider()
    remote.provisionInvited.mockImplementation(async () => {
      const [staff] = await db.select().from(teamMembers).where(eq(teamMembers.username, 'samperson'))
      await updateTeamMember(db, staff.id, { status: 'inactive' })
      return { subject }
    })
    expect((await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, remote)).state).toBe('uncertain')
    expect((await db.select().from(iamInvitations).where(eq(iamInvitations.id, invitation.id)))[0].state).toBe('revoked')
  })

  it('rejects expired sessions, missing Last Name and existing email before creating a provider account', async () => {
    const { invitation, exchange } = await invite()
    const remote = provider()
    await expect(claimInvitation(db, config, { ...person, lastName: '', invitationId: invitation.id, claimToken: exchange.token }, remote)).rejects.toThrow()
    await expect(claimInvitation(db, config, { ...person, email: 'owner@example.test', invitationId: invitation.id, claimToken: exchange.token }, remote)).rejects.toThrow()
    const old = await exchangeInvitationToken(db, (await invite()).token, config, Date.now() - 31 * 60_000)
    await expect(claimInvitation(db, config, { ...person, invitationId: old!.invitation.id, claimToken: old!.token }, remote)).rejects.toThrow()
    expect(remote.provisionInvited).not.toHaveBeenCalled()
  })

  it('refuses email recovery for an active invited account without actual email ownership proof', async () => {
    const { invitation, exchange } = await invite()
    const result = await claimInvitation(db, config, { ...person, invitationId: invitation.id, claimToken: exchange.token }, provider())
    vi.stubEnv('AUTH_SELF_SERVICE_ENABLED', 'true')
    const sendRecovery = vi.fn()
    const attempt = await startRecovery(db, config, 'staff', person.email, { sendRecovery })
    expect(sendRecovery).not.toHaveBeenCalled()
    await expect(verifyRecoveryCode(db, config, attempt.token, '123456', { verifyEmailCode: vi.fn(), inspectProvisionedUser: vi.fn(), logout: vi.fn() })).rejects.toThrow()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, result.identityId)))[0].state).toBe('provisioned')
  })
})

describe('verified-email recovery compatibility', () => {
  beforeEach(() => vi.stubEnv('AUTH_SELF_SERVICE_ENABLED', 'true'))
  it('starts, verifies and completes recovery without exposing provider tokens or locking before password submission', async () => {
    const sendRecovery = vi.fn().mockResolvedValue(undefined)
    const start = await startRecovery(db, config, 'staff', 'owner@example.test', { sendRecovery })
    expect(sendRecovery).toHaveBeenCalledOnce()
    expect(start.token).toMatch(/^rc1_/)
    const verifyProvider = {
      verifyEmailCode: vi.fn().mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000002', accessToken: 'recovery-access', refreshToken: 'recovery-refresh', accessExpiresAt: new Date(Date.now() + 60_000).toISOString() }),
      inspectProvisionedUser: vi.fn().mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000002', email: 'owner@example.test', emailConfirmedAt: new Date().toISOString() }),
      logout: vi.fn().mockResolvedValue(undefined),
    }
    await expect(verifyRecoveryCode(db, config, start.token, '123456', verifyProvider)).resolves.toMatchObject({ state: 'verified' })
    expect(verifyProvider.logout).not.toHaveBeenCalled()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'owner-identity')))[0]).toMatchObject({ state: 'provisioned', active: true, revision: 1 })
    const completeProvider = {
      changeOwnPassword: vi.fn().mockResolvedValue({ subject: '00000000-0000-4000-8000-000000000002' }),
      logout: vi.fn().mockResolvedValue(undefined),
    }
    await expect(completeRecovery(db, config, start.token, 'synthetic-new-password-123', completeProvider)).resolves.toMatchObject({ state: 'completed', next: '/login' })
    expect(completeProvider.changeOwnPassword).toHaveBeenCalledOnce()
    expect(completeProvider.logout).toHaveBeenCalledOnce()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'owner-identity')))[0]).toMatchObject({ state: 'provisioned', active: true, revision: 2 })
  })

  it('keeps a lost password-change response closed and permits a new verified-email recovery', async () => {
    const ownerSubject = '00000000-0000-4000-8000-000000000002'
    const sendRecovery = vi.fn().mockResolvedValue(undefined)
    const proof = { verifyEmailCode: vi.fn().mockResolvedValue({ subject: ownerSubject, accessToken: 'synthetic-recovery-access', refreshToken: 'synthetic-recovery-refresh', accessExpiresAt: new Date(Date.now() + 60_000).toISOString() }),
      inspectProvisionedUser: vi.fn().mockResolvedValue({ subject: ownerSubject, email: 'owner@example.test', emailConfirmedAt: new Date().toISOString() }), logout: vi.fn().mockResolvedValue(undefined) }
    const first = await startRecovery(db, config, 'staff', 'owner@example.test', { sendRecovery })
    await verifyRecoveryCode(db, config, first.token, '123456', proof)
    const failedMutation = { changeOwnPassword: vi.fn().mockRejectedValue(new Error('synthetic-lost-response')), logout: vi.fn().mockResolvedValue(undefined) }
    await expect(completeRecovery(db, config, first.token, 'synthetic-new-password', failedMutation)).rejects.toThrow()
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'owner-identity')))[0]).toMatchObject({ state: 'pending', revision: 2 })
    expect(failedMutation.logout).toHaveBeenCalledOnce()
    await expect(completeRecovery(db, config, first.token, 'synthetic-new-password', failedMutation)).rejects.toThrow()
    expect(failedMutation.changeOwnPassword).toHaveBeenCalledOnce()
    const next = await startRecovery(db, config, 'staff', 'owner@example.test', { sendRecovery })
    await verifyRecoveryCode(db, config, next.token, '123456', proof)
    await expect(completeRecovery(db, config, next.token, 'synthetic-new-password', { changeOwnPassword: vi.fn().mockResolvedValue({ subject: ownerSubject }), logout: vi.fn().mockResolvedValue(undefined) })).resolves.toMatchObject({ state: 'completed' })
    expect((await db.select().from(iamIdentities).where(eq(iamIdentities.id, 'owner-identity')))[0]).toMatchObject({ state: 'provisioned', revision: 3 })
  })

  it('does not issue provider recovery for unknown identities and returns an opaque capability', async () => {
    const sendRecovery = vi.fn().mockResolvedValue(undefined)
    const start = await startRecovery(db, config, 'staff', 'unknown@example.test', { sendRecovery })
    expect(start.token).toMatch(/^rc1_/)
    expect(sendRecovery).not.toHaveBeenCalled()
  })

})
