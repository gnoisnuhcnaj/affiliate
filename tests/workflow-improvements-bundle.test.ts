import { afterEach, describe, expect, it, vi } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import type { RoleGate } from '@/lib/api-auth-middleware'

const routeMocks = vi.hoisted(() => ({
  db: vi.fn<() => Promise<DbConnection>>(),
  gate: vi.fn<() => Promise<RoleGate>>(),
}))

vi.mock('@/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db')>()),
  getDbOrThrow: routeMocks.db,
}))

vi.mock('@/lib/api-auth-middleware', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-auth-middleware')>()),
  requirePagePermission: routeMocks.gate,
}))

import { POST as revealAccountPost } from '@/app/api/accounts/[id]/reveal/route'
import { POST as revealHistoryPost } from '@/app/api/account-history/[id]/reveal/route'
import { POST as paymentPost } from '@/app/api/creator-space/review/[id]/payment/route'
import { POST as productsPost } from '@/app/api/products/route'
import { GET as publicPhotosGet } from '@/app/photos/[...key]/route'
import { createMobileUploadJobsClient } from '@/connector/core/mobile-upload-scheduler'
import {
  accountHistory,
  accounts,
  activityLog,
  appSettings,
  contents,
  iamApplications,
  iamOrganizations,
  tiktokCartJobs,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import {
  ACCOUNT_CROSSPOST_PREFS_KEY,
  MAX_CROSSPOST_IDENTITIES,
  getIdentityCrossPostPrefs,
  setIdentityCrossPostPrefs,
} from '@/lib/account-crosspost-prefs'
import {
  getConnectorBridgeRuntimeMap,
  recordConnectorBridgeRuntime,
} from '@/lib/connector-bridge-status'
import { encryptSecret } from '@/lib/crypto'
import {
  getMobileCalibrationConfig,
  resetMobileCalibrationPlatform,
  updateMobileCalibrationPlatform,
} from '@/lib/mobile-calibration-server'
import {
  affiliateLinkWarningMessage,
  classifyAffiliateLink,
  platformLinkError,
} from '@/lib/products'
import {
  assignPlatformAccountToDevice,
  listWorkspaceDeviceAccountSlots,
} from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('affiliate link guardrails classifier', () => {
  it('distinguishes official Shopee & TikTok affiliate links from direct catalog URLs', () => {
    expect(classifyAffiliateLink('shopee', '')).toBe('missing')
    expect(classifyAffiliateLink('shopee', 'https://s.shopee.co.id/9f6ABC123')).toBe('affiliate')
    expect(classifyAffiliateLink('shopee', 'shp.ee/abc1234')).toBe('affiliate')
    expect(
      classifyAffiliateLink('shopee', 'https://shopee.co.id/product/123/456?mmp_pid=an_113'),
    ).toBe('affiliate')
    expect(
      classifyAffiliateLink(
        'shopee',
        'https://shopee.co.id/LIVOU-Odette-Oversized-Shirt-i.12345.67890',
      ),
    ).toBe('catalog_warning')
    expect(
      affiliateLinkWarningMessage(
        'shopee',
        'https://shopee.co.id/LIVOU-Odette-Oversized-Shirt-i.12345.67890',
      ),
    ).toContain('s.shopee.co.id')
    expect(affiliateLinkWarningMessage('shopee', 'https://s.shopee.co.id/9f6ABC123')).toBeNull()

    expect(classifyAffiliateLink('tiktok', 'https://vt.tokopedia.com/t/ZS9a1bpcxbe4S-yF86I/')).toBe(
      'affiliate',
    )
    expect(classifyAffiliateLink('tiktok', 'https://vt.tiktok.com/ZSNxyz123/')).toBe('affiliate')
    expect(classifyAffiliateLink('tiktok', 'https://www.tokopedia.com/livou/odette-shirt')).toBe(
      'catalog_warning',
    )
  })
})

describe('connector bundle SHA reporting, calibration behavior persistence, and Instagram cross-post prefs', () => {
  it('forwards connectorBundleSha256 on poll_due_jobs and throttles duplicate bridge runtime writes', async () => {
    const sha = 'a'.repeat(64)
    const sentBodies: unknown[] = []
    const client = createMobileUploadJobsClient({
      origin: 'https://affiliate.livougroup.com',
      credential: `wbridge_${'A'.repeat(21)}_${'B'.repeat(43)}`,
      connectorBundleSha256: sha,
      fetch: async (_input, init) => {
        sentBodies.push(JSON.parse(String(init?.body ?? '{}')))
        return new Response(JSON.stringify({ jobs: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    })
    await client.pollDueJobs(['R58M364DQSA'])
    expect(sentBodies[0]).toEqual({
      action: 'poll_due_jobs',
      onlineSerials: ['R58M364DQSA'],
      connectorBundleSha256: sha,
    })

    const db = await createTestDb()
    const t0 = Date.parse('2026-12-16T15:00:00.000Z')
    await recordConnectorBridgeRuntime(db, 'bridge-1', sha, t0)
    await recordConnectorBridgeRuntime(db, 'bridge-1', sha, t0 + 60_000)
    const afterThrottle = await getConnectorBridgeRuntimeMap(db)
    expect(afterThrottle['bridge-1']).toEqual({
      bundleSha256: sha,
      reportedAt: '2026-12-16T15:00:00.000Z',
    })

    const sha2 = 'b'.repeat(64)
    await recordConnectorBridgeRuntime(db, 'bridge-1', sha2, t0 + 61_000)
    const afterUpdate = await getConnectorBridgeRuntimeMap(db)
    expect(afterUpdate['bridge-1']?.bundleSha256).toBe(sha2)
  })

  it('merges and persists platform behavior tuning overrides in Mobile Calibration DB', async () => {
    const db = await createTestDb()

    await updateMobileCalibrationPlatform(db, {
      platform: 'shopee',
      mode: 'merge',
      behavior: {
        publishTapMode: 'short_press',
        publishTapDurationMs: 90,
        postPublishWaitMs: 4500,
      },
      notes: 'Try short_press for Shopee Posting',
      updatedBy: 'Jan',
    })

    await updateMobileCalibrationPlatform(db, {
      platform: 'shopee',
      mode: 'merge',
      behavior: {
        postPublishRecheckWaitMs: 3000,
      },
    })

    const loaded = await getMobileCalibrationConfig(db)
    expect(loaded.platforms.shopee?.behavior).toEqual({
      publishTapMode: 'short_press',
      publishTapDurationMs: 90,
      postPublishWaitMs: 4500,
      postPublishRecheckWaitMs: 3000,
    })
  })

  it('stores and cleans up per-identity Instagram cross-post preferences', async () => {
    const db = await createTestDb()

    expect(await getIdentityCrossPostPrefs(db, '@SliceOfLivou')).toEqual({
      instagramToFacebook: false,
      instagramToThreads: false,
    })

    await setIdentityCrossPostPrefs(db, {
      identity: '@SliceOfLivou',
      instagramToFacebook: true,
      instagramToThreads: true,
    })
    expect(await getIdentityCrossPostPrefs(db, 'sliceoflivou')).toEqual({
      instagramToFacebook: true,
      instagramToThreads: true,
    })

    const cleared = await setIdentityCrossPostPrefs(db, {
      identity: 'sliceoflivou',
      instagramToFacebook: false,
      instagramToThreads: false,
    })
    expect(cleared.prefs.sliceoflivou).toBeUndefined()
  })

  it('preserves platform behavior and notes when resetting the last calibrated role (A.6)', async () => {
    const db = await createTestDb()

    await updateMobileCalibrationPlatform(db, {
      platform: 'shopee',
      mode: 'merge',
      roles: { publish: ['exact:Posting'] },
      behavior: { publishTapMode: 'short_press', publishTapDurationMs: 90 },
      notes: 'Pertahankan behavior & catatan saat role direset',
      updatedBy: 'Jan',
    })

    const afterRoleReset = await resetMobileCalibrationPlatform(db, {
      platform: 'shopee',
      role: 'publish',
    })
    expect(afterRoleReset.calibration.platforms.shopee?.roles).toBeUndefined()
    expect(afterRoleReset.calibration.platforms.shopee?.behavior).toEqual({
      publishTapMode: 'short_press',
      publishTapDurationMs: 90,
    })
    expect(afterRoleReset.calibration.platforms.shopee?.notes).toBe(
      'Pertahankan behavior & catatan saat role direset',
    )

    // When a platform only had one role and no packageNames/behavior/notes, resetting removes the platform entry cleanly.
    await updateMobileCalibrationPlatform(db, {
      platform: 'instagram',
      mode: 'merge',
      roles: { publish: ['exact:Bagikan'] },
    })
    const afterEmptyReset = await resetMobileCalibrationPlatform(db, {
      platform: 'instagram',
      role: 'publish',
    })
    expect(afterEmptyReset.calibration.platforms.instagram).toBeUndefined()
  })

  it('rejects prototype keys, uses Object.hasOwn, enforces identity cap, and serializes app_settings updates (A.10b)', async () => {
    const db = await createTestDb()

    for (const forbidden of ['__proto__', '@__PROTO__', 'constructor', 'Constructor', 'prototype']) {
      await expect(
        setIdentityCrossPostPrefs(db, {
          identity: forbidden,
          instagramToFacebook: true,
        }),
      ).rejects.toThrow()
      expect(await getIdentityCrossPostPrefs(db, forbidden)).toEqual({
        instagramToFacebook: false,
        instagramToThreads: false,
      })
    }

    // Object.prototype properties such as toString/valueOf must never leak as truthy settings.
    expect(await getIdentityCrossPostPrefs(db, 'toString')).toEqual({
      instagramToFacebook: false,
      instagramToThreads: false,
    })

    // Prototype bridge keys must be ignored without persisting.
    const sha = 'c'.repeat(64)
    await recordConnectorBridgeRuntime(db, '__proto__', sha)
    await recordConnectorBridgeRuntime(db, 'constructor', sha)
    await recordConnectorBridgeRuntime(db, 'prototype', sha)
    expect(await getConnectorBridgeRuntimeMap(db)).toEqual({})

    // Concurrent locked updates must preserve both identities without lost updates.
    await Promise.all([
      setIdentityCrossPostPrefs(db, { identity: '@akun_satu', instagramToFacebook: true }),
      setIdentityCrossPostPrefs(db, { identity: '@akun_dua', instagramToThreads: true }),
    ])
    expect(await getIdentityCrossPostPrefs(db, 'akun_satu')).toEqual({
      instagramToFacebook: true,
      instagramToThreads: false,
    })
    expect(await getIdentityCrossPostPrefs(db, 'akun_dua')).toEqual({
      instagramToFacebook: false,
      instagramToThreads: true,
    })

    // Cap enforcement at MAX_CROSSPOST_IDENTITIES: updating existing entries works, adding beyond cap throws.
    const cappedMap: Record<string, { instagramToFacebook: boolean; instagramToThreads: boolean }> = {}
    for (let index = 0; index < MAX_CROSSPOST_IDENTITIES; index += 1) {
      cappedMap[`akun_${index}`] = { instagramToFacebook: true, instagramToThreads: false }
    }
    await db
      .insert(appSettings)
      .values({
        key: ACCOUNT_CROSSPOST_PREFS_KEY,
        value: JSON.stringify(cappedMap),
        updatedAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: JSON.stringify(cappedMap), updatedAt: new Date().toISOString() },
      })

    await expect(
      setIdentityCrossPostPrefs(db, { identity: 'akun_overflow', instagramToFacebook: true }),
    ).rejects.toThrow(/Batas maksimum/)
    const updatedExisting = await setIdentityCrossPostPrefs(db, {
      identity: 'akun_0',
      instagramToThreads: true,
    })
    expect(updatedExisting.setting).toEqual({
      instagramToFacebook: true,
      instagramToThreads: true,
    })
  })

  it('blocks legacy agent/screenshots and private prefixes on public /photos proxy (A.1)', async () => {
    for (const key of [
      ['agent', 'screenshots', 'leak.png'],
      ['private', 'mobile-screenshots', 'leak.png'],
      ['Private', 'mobile-screenshots', 'leak.png'],
    ]) {
      const response = await publicPhotosGet(
        new Request(`http://localhost/photos/${key.join('/')}`),
        { params: Promise.resolve({ key }) },
      )
      expect(response.status).toBe(404)
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  })
})

function mockAdminGate(overrides?: { id?: string; name?: string; canManageAffiliateLinks?: boolean }): RoleGate {
  return {
    ok: true,
    role: 'admin',
    member: {
      id: overrides?.id ?? 'member-rina',
      name: overrides?.name ?? 'Rina Admin',
      type: 'human',
      status: 'active',
      notes: null,
      createdAt: '2026-10-01T00:00:00.000Z',
      username: 'rina',
      role: 'admin',
      accountLevel: 'admin',
      allowedPages: null,
      pagePermissions: null,
      canManageAffiliateLinks: overrides?.canManageAffiliateLinks ?? true,
    },
  }
}

describe('security hardening B.2, B.3, and B.7', () => {
  it('rejects javascript:, data:, non-http(s), and malformed links in platformLinkError and POST /api/products (B.3)', async () => {
    for (const bad of [
      'javascript:alert(1)//shopee.co.id',
      'JavaScript:alert("shopee")',
      'data:text/html,<script>alert("shopee")</script>',
      'vbscript:shopee.co.id',
      'file:///etc/passwd#shopee',
      'shopee',
    ]) {
      expect(platformLinkError('shopee', bad)).not.toBeNull()
    }
    for (const bad of [
      'javascript:alert(1)//tiktok.com',
      'data:text/html,tokopedia',
      'file:///tmp/tiktok',
      'tiktok',
    ]) {
      expect(platformLinkError('tiktok', bad)).not.toBeNull()
    }

    expect(platformLinkError('shopee', 'https://s.shopee.co.id/abc')).toBeNull()
    expect(platformLinkError('shopee', 'shp.ee/abc')).toBeNull()
    expect(platformLinkError('tiktok', 'https://vt.tokopedia.com/t/abc')).toBeNull()
    expect(platformLinkError('tiktok', '')).toBeNull()

    vi.stubEnv('AUTH_APP_ORIGIN', '')
    vi.stubEnv('S3_ENDPOINT', 'https://s3.example.test')
    vi.stubEnv('S3_ACCESS_KEY_ID', 'key')
    vi.stubEnv('S3_SECRET_ACCESS_KEY', 'secret')
    vi.stubEnv('S3_BUCKET', 'bucket')
    vi.stubEnv('S3_PUBLIC_URL', 'https://cdn.example.test')
    vi.stubEnv('S3_FORCE_PATH_STYLE', 'false')
    routeMocks.gate.mockResolvedValue(mockAdminGate({ canManageAffiliateLinks: true }))

    const makeProductForm = (affiliateShopeeLink: string) => {
      const form = new FormData()
      form.append('photo', new File([new Uint8Array([0xff, 0xd8, 0xff])], 'cover.jpg', { type: 'image/jpeg' }))
      form.append('brand', 'Livou')
      form.append('name', 'Odette Shirt')
      form.append('shopeeLink', 'https://shopee.co.id/odette')
      form.append('picMemberId', 'member-rina')
      form.append('affiliateShopeeLink', affiliateShopeeLink)
      form.append('affiliateShopeeAccountId', 'acc-shopee-1')
      return form
    }

    // Cross-origin POST /api/products is blocked with 403.
    const csrfRes = await productsPost(
      new Request('https://affiliate.example.test/api/products', {
        method: 'POST',
        headers: { origin: 'https://evil.example.test' },
        body: makeProductForm('https://s.shopee.co.id/valid'),
      }),
    )
    expect(csrfRes.status).toBe(403)

    // Same-origin POST /api/products rejects unsafe affiliate link schemes with 400 before DB/S3.
    for (const badAffiliate of [
      'javascript:alert(1)//shopee.co.id',
      'data:text/html,<script>shopee</script>',
    ]) {
      const res = await productsPost(
        new Request('https://affiliate.example.test/api/products', {
          method: 'POST',
          headers: { origin: 'https://affiliate.example.test' },
          body: makeProductForm(badAffiliate),
        }),
      )
      expect(res.status).toBe(400)
      expect(routeMocks.db).not.toHaveBeenCalled()
    }
  })

  it('enforces sameOriginMutation, no-store headers, and authoritative session attribution on reveal & payment routes (B.2)', async () => {
    const db = await createTestDb()
    routeMocks.db.mockResolvedValue(db)
    routeMocks.gate.mockResolvedValue(mockAdminGate({ id: 'member-rina', name: 'Rina Admin' }))
    vi.stubEnv('CREDENTIALS_SECRET', 'test-credentials-secret-key')
    vi.stubEnv('AUTH_APP_ORIGIN', 'https://affiliate.example.test')
    vi.stubEnv('SESSION_SECRET', 'test-session-secret')

    const accountId = nanoid()
    const historyId = nanoid()
    await db.insert(accounts).values({
      id: accountId,
      platform: 'tiktok',
      username: '@livou_secret',
      passwordEncrypted: encryptSecret('synthetic-live-123'),
    })
    await db.insert(accountHistory).values({
      id: historyId,
      accountId,
      field: 'password',
      oldValue: encryptSecret('old-pass-1'),
      newValue: encryptSecret('new-pass-2'),
    })

    // Missing or mismatched Origin must be refused with 403 + no-store.
    const badOriginReveal = await revealAccountPost(
      new Request('http://0.0.0.0:3000/api/accounts/id/reveal', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example.test' },
        body: JSON.stringify({ revealedBy: 'Rina' }),
      }),
      { params: Promise.resolve({ id: accountId }) },
    )
    expect(badOriginReveal.status).toBe(403)
    expect(badOriginReveal.headers.get('cache-control')).toBe('private, no-store')
    expect(badOriginReveal.headers.get('vary')).toBe('Cookie')

    const missingOriginHistory = await revealHistoryPost(
      new Request('http://0.0.0.0:3000/api/account-history/id/reveal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revealedBy: 'Rina' }),
      }),
      { params: Promise.resolve({ id: historyId }) },
    )
    expect(missingOriginHistory.status).toBe(403)
    expect(missingOriginHistory.headers.get('cache-control')).toBe('private, no-store')

    // Valid public Origin behind reverse-proxy TLS works and logs authoritative session member, never forged body.revealedBy.
    const liveRes = await revealAccountPost(
      new Request('http://0.0.0.0:3000/api/accounts/id/reveal', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://affiliate.example.test' },
        body: JSON.stringify({ revealedBy: 'Forged Founder Name' }),
      }),
      { params: Promise.resolve({ id: accountId }) },
    )
    expect(liveRes.status).toBe(200)
    expect(liveRes.headers.get('cache-control')).toBe('private, no-store')
    expect(liveRes.headers.get('vary')).toBe('Cookie')
    expect(await liveRes.json()).toEqual({ password: 'synthetic-live-123' })

    const historyRes = await revealHistoryPost(
      new Request('http://0.0.0.0:3000/api/account-history/id/reveal', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://affiliate.example.test' },
        body: JSON.stringify({ revealedBy: 'Another Forged Actor' }),
      }),
      { params: Promise.resolve({ id: historyId }) },
    )
    expect(historyRes.status).toBe(200)
    expect(historyRes.headers.get('cache-control')).toBe('private, no-store')
    expect(historyRes.headers.get('vary')).toBe('Cookie')
    expect(await historyRes.json()).toEqual({ oldValue: 'old-pass-1', newValue: 'new-pass-2' })

    const logs = await db.select().from(activityLog)
    const liveEvent = logs.find((entry) => entry.event === 'account_password_revealed')
    const histEvent = logs.find((entry) => entry.event === 'account_history_password_revealed')
    expect(JSON.parse(liveEvent?.detail ?? '{}')).toMatchObject({
      accountId,
      revealedBy: 'Rina Admin (member-rina)',
    })
    expect(JSON.parse(histEvent?.detail ?? '{}')).toMatchObject({
      accountId,
      historyId,
      revealedBy: 'Rina Admin (member-rina)',
    })

    // Creator-space payment route accepts AUTH_APP_ORIGIN behind reverse proxy (internal 0.0.0.0:3000) and rejects foreign origin.
    const badOriginPayment = await paymentPost(
      new Request('http://0.0.0.0:3000/api/creator-space/review/sub-1/payment', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example.test' },
        body: JSON.stringify({ expectedRevision: 0 }),
      }),
      { params: Promise.resolve({ id: 'sub-1' }) },
    )
    expect(badOriginPayment.status).toBe(403)

    const proxiedPayment = await paymentPost(
      new Request('http://0.0.0.0:3000/api/creator-space/review/sub-1/payment', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://affiliate.example.test' },
        body: JSON.stringify({ expectedRevision: 0 }),
      }),
      { params: Promise.resolve({ id: 'sub-1' }) },
    )
    // Passes origin check and hits payload validation (400), not 403.
    expect(proxiedPayment.status).toBe(400)
  })

  it('enforces migration 0102 constraints/indexes and guards null-workspace accounts in multi-workspace mode (B.7)', async () => {
    const db = await createTestDb()

    await db.insert(iamOrganizations).values([
      { id: 'org-b7-a', name: 'Org B7 A' },
      { id: 'org-b7-b', name: 'Org B7 B' },
    ])
    await db.insert(iamApplications).values({ id: 'app-b7', name: 'Affiliate' })
    await db.insert(workspaces).values([
      { id: 'ws-a', organizationId: 'org-b7-a', applicationId: 'app-b7', name: 'Workspace A', active: true },
      { id: 'ws-b', organizationId: 'org-b7-b', applicationId: 'app-b7', name: 'Workspace B', active: true },
    ])
    await db.insert(workspaceBridges).values([
      { id: 'bridge-a', workspaceId: 'ws-a', name: 'PC A', hostId: 'host-a' },
      { id: 'bridge-b', workspaceId: 'ws-b', name: 'PC B', hostId: 'host-b' },
    ])
    await db.insert(workspaceDevices).values([
      { id: 'dev-a', workspaceId: 'ws-a', bridgeId: 'bridge-a', serial: 'SER-A', name: 'HP A', state: 'device' },
      { id: 'dev-b', workspaceId: 'ws-b', bridgeId: 'bridge-b', serial: 'SER-B', name: 'HP B', state: 'device' },
    ])

    await db.insert(accounts).values([
      { id: 'acc-legacy', workspaceId: null, platform: 'tiktok', username: '@legacy_unassigned' },
      { id: 'acc-ws-a', workspaceId: 'ws-a', platform: 'tiktok', username: '@tenant_a' },
      { id: 'acc-ws-b', workspaceId: 'ws-b', platform: 'tiktok', username: '@tenant_b' },
    ])
    await db.insert(contents).values({ id: 'cnt-b7', filename: 'cover.jpg', jenis: 'single_photo' })
    await db.insert(unggahans).values({
      id: 'ung-b7',
      contentId: 'cnt-b7',
      platform: 'tiktok',
      socialAccountId: 'acc-ws-a',
      linkUpload: 'https://www.tiktok.com/@tenant_a/video/1',
      uploadedAt: '2026-12-18T10:00',
    })

    // 1. CHECK constraints on tiktok_cart_jobs reject invalid status & execution_state.
    await expect(
      db.insert(tiktokCartJobs).values({
        id: 'job-bad-status',
        workspaceId: 'ws-a',
        unggahanId: 'ung-b7',
        contentId: 'cnt-b7',
        accountId: 'acc-ws-a',
        deviceId: 'dev-a',
        scheduledAt: '2099-12-20T10:00:00.000Z',
        status: 'invalid_status',
      }),
    ).rejects.toThrow()

    await expect(
      db.insert(tiktokCartJobs).values({
        id: 'job-bad-exec',
        workspaceId: 'ws-a',
        unggahanId: 'ung-b7',
        contentId: 'cnt-b7',
        accountId: 'acc-ws-a',
        deviceId: 'dev-a',
        scheduledAt: '2099-12-20T10:00:00.000Z',
        status: 'scheduled',
        executionState: 'invalid_exec',
      }),
    ).rejects.toThrow()

    // 2. Composite FK rejects cross-workspace (workspace_id, device_id) while allowing legacy workspace_id=null.
    await expect(
      db.insert(tiktokCartJobs).values({
        id: 'job-wrong-device',
        workspaceId: 'ws-a',
        unggahanId: 'ung-b7',
        contentId: 'cnt-b7',
        accountId: 'acc-ws-a',
        deviceId: 'dev-b',
        scheduledAt: '2099-12-20T10:00:00.000Z',
        status: 'scheduled',
      }),
    ).rejects.toThrow()

    await db.insert(tiktokCartJobs).values({
      id: 'job-legacy-null-ws',
      workspaceId: null,
      unggahanId: 'ung-b7',
      contentId: 'cnt-b7',
      accountId: 'acc-ws-a',
      deviceId: 'dev-a',
      scheduledAt: '2099-12-20T10:00:00.000Z',
      status: 'scheduled',
    })

    // 3. Partial unique index blocks a second active cart job for the same unggahan_id even on another device.
    await expect(
      db.insert(tiktokCartJobs).values({
        id: 'job-dup-active',
        workspaceId: 'ws-a',
        unggahanId: 'ung-b7',
        contentId: 'cnt-b7',
        accountId: 'acc-ws-a',
        deviceId: 'dev-a',
        scheduledAt: '2099-12-20T11:00:00.000Z',
        status: 'running',
        executionState: 'claimed',
      }),
    ).rejects.toThrow()

    // Canceling the first job allows inserting a new active job cleanly.
    await db.update(tiktokCartJobs).set({ status: 'canceled' }).where(eq(tiktokCartJobs.id, 'job-legacy-null-ws'))
    await db.insert(tiktokCartJobs).values({
      id: 'job-replacement',
      workspaceId: 'ws-a',
      unggahanId: 'ung-b7',
      contentId: 'cnt-b7',
      accountId: 'acc-ws-a',
      deviceId: 'dev-a',
      scheduledAt: '2099-12-20T12:00:00.000Z',
      status: 'scheduled',
    })

    // 4. Composite index & RLS policies from 0102 are registered in Postgres catalog.
    const indexResult = await db.execute(
      sql`select indexname from pg_indexes where schemaname = 'public' and indexname in ('tiktok_cart_jobs_active_unggahan_unique', 'mobile_exec_logs_workspace_outcome_finished_idx')`,
    )
    const indexRows = ('rows' in indexResult ? indexResult.rows : indexResult) as Array<{ indexname: string }>
    expect(indexRows.map((row) => row.indexname).sort()).toEqual([
      'mobile_exec_logs_workspace_outcome_finished_idx',
      'tiktok_cart_jobs_active_unggahan_unique',
    ])

    const rlsResult = await db.execute(
      sql`select tablename from pg_policies where schemaname = 'public' and tablename in ('device_platform_states', 'device_platform_account_slots', 'tiktok_cart_jobs', 'mobile_device_execution_logs')`,
    )
    const rlsRows = ('rows' in rlsResult ? rlsResult.rows : rlsResult) as Array<{ tablename: string }>
    expect(rlsRows.map((row) => row.tablename).sort()).toEqual([
      'device_platform_account_slots',
      'device_platform_states',
      'mobile_device_execution_logs',
      'tiktok_cart_jobs',
    ])

    // 5. Multi-workspace mode refuses implicit adoption of accounts.workspace_id IS NULL.
    vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', '')
    const slotsA = await listWorkspaceDeviceAccountSlots(db, 'ws-a')
    expect((slotsA.platformAccounts ?? []).map((acc) => acc.accountId)).toEqual(['acc-ws-a'])
    await expect(
      assignPlatformAccountToDevice(db, 'ws-a', { deviceId: 'dev-a', accountId: 'acc-legacy' }),
    ).rejects.toThrow()

    // Explicit INTERNAL_INVENTORY_WORKSPACE_ID allows legacy null-workspace adoption ONLY for that inventory workspace.
    vi.stubEnv('INTERNAL_INVENTORY_WORKSPACE_ID', 'ws-a')
    const inventorySlotsA = await listWorkspaceDeviceAccountSlots(db, 'ws-a')
    const inventoryIdsA = (inventorySlotsA.platformAccounts ?? []).map((acc) => acc.accountId)
    expect(inventoryIdsA).toEqual(expect.arrayContaining(['acc-legacy', 'acc-ws-a']))
    expect(inventoryIdsA).not.toContain('acc-ws-b')
    const tenantSlotsB = await listWorkspaceDeviceAccountSlots(db, 'ws-b')
    expect((tenantSlotsB.platformAccounts ?? []).map((acc) => acc.accountId)).toEqual(['acc-ws-b'])
  })
})
