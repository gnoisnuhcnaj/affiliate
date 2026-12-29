import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { eq, isNotNull, sql } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { encryptSecret } from '@/lib/crypto'
import { createTestDb } from './helpers/test-db'

vi.mock('@/lib/workspaces/transaction', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/workspaces/transaction')>()
  const { resolveWorkspaceContext } = await import('@/lib/workspaces/context')
  const { sql: drizzleSql } = await import('drizzle-orm')
  return {
    ...actual,
    withWorkspaceTransaction: async <T>(
      db: DbConnection,
      principal: Parameters<typeof resolveWorkspaceContext>[1],
      workspaceId: string,
      run: (tx: DbConnection) => Promise<T>,
    ) =>
      db.transaction(async transaction => {
        const tx = transaction as DbConnection
        const context = await resolveWorkspaceContext(tx, principal, workspaceId)
        if (!context) throw new Error('Akses workspace ditolak')
        await tx.execute(drizzleSql`select set_config('app.workspace_id', ${context.workspaceId}, true)`)
        return run(tx)
      }),
  }
})

import {
  accounts,
  agentClients,
  agentDelegations,
  contentProducts,
  contents,
  iamApplications,
  iamGrants,
  iamIdentities,
  iamMemberships,
  iamOrganizations,
  iamPrincipalMappings,
  mobileDeviceExecutionLogs,
  mobileFlowRuns,
  nativeMcpClientSessions,
  nativeMobileSessions,
  products,
  teamMembers,
  unggahans,
  workspaceBridges,
  workspaceDevices,
  workspaceMembers,
  workspaces,
} from '@/db/schema'
import { MAX_CLIENT_SESSIONS } from '@/lib/agent-mcp/native-client-sessions'
import { setWebsiteAccess } from '@/lib/agent-website-access'
import type { DbConnection } from '@/db'
import {
  validateCalibrationPattern,
  type MobileCalibrationConfig,
} from '@/connector/protocol/mobile-calibration'
import {
  createDefaultDeviceAccountChecker,
  createDefaultMobileMcpUploadDriver,
  createDefaultMobileMetricsReader,
  diagnosePlatformScreenElements,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import { createMobileUploadJobsClient } from '@/connector/core/mobile-upload-scheduler'
import { nativeCatalogDigest } from '@/connector/protocol/native-mobile-session'
import { beginAgentConsent, decideAgentConsent } from '@/lib/agent-auth/consent'
import { AGENT_CONTROL_SCOPE, agentControlResource } from '@/lib/agent-auth/contract'
import { createAgentTokenFamily } from '@/lib/agent-auth/refresh-tokens'
import { handleNativeControlGateway } from '@/lib/agent-mcp/native-control-gateway'
import type { NativeControlBinding } from '@/lib/agent-mcp/native-control-policy'
import { handleMobileUploadJobsRequest } from '@/lib/mobile-upload-runner'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('mobile live calibration protocol & dynamic uploader overrides', () => {
  it('validates safe patterns and rejects ReDoS / backreference / lookbehind regexes', () => {
    expect(validateCalibrationPattern('buat video')).toEqual({ ok: true, normalized: 'buat video' })
    expect(validateCalibrationPattern('com.shopee.id:id/btn_record')).toEqual({
      ok: true,
      normalized: 'com.shopee.id:id/btn_record',
    })
    expect(validateCalibrationPattern('exact:Buat Video')).toEqual({
      ok: true,
      normalized: 'exact:Buat Video',
    })
    expect(validateCalibrationPattern('re:\\b(rekam|unggah)\\b')).toEqual({
      ok: true,
      normalized: 're:\\b(rekam|unggah)\\b',
    })

    expect(validateCalibrationPattern('re:(a+)+b').ok).toBe(false)
    expect(validateCalibrationPattern('re:(foo)\\1').ok).toBe(false)
    expect(validateCalibrationPattern('re:(?<=abc)def').ok).toBe(false)
    expect(validateCalibrationPattern('re:[unclosed').ok).toBe(false)
    expect(validateCalibrationPattern('   ').ok).toBe(false)
  })

  it('applies dynamic calibration overrides live to upload driver, account checker, metrics reader, and screen diagnostics without changing code defaults', async () => {
    // Simulated redesigned Shopee app with unfamiliar button IDs & custom labels.
    const redesignedShopeeScreen = JSON.stringify([
      {
        ref: '@e1',
        type: 'ImageButton',
        text: '',
        label: 'Rekam Konten Baru',
        identifier: 'com.shopee.id:id/v4_sho_rec_fab',
        coordinates: { x: 500, y: 2100, width: 100, height: 100 },
      },
      {
        ref: '@e2',
        type: 'TextView',
        text: 'toko_galaksi',
        label: '',
        identifier: 'com.shopee.id:id/v4_me_nick_hdr',
        coordinates: { x: 100, y: 120, width: 300, height: 60 },
      },
    ])

    // Without overrides, the unfamiliar Shopee v4 button ID is not matched.
    const beforeDiag = diagnosePlatformScreenElements(redesignedShopeeScreen, 'shopee')
    expect(beforeDiag.matchedRoles.create).toBe(false)

    // With dynamic calibration config, it matches immediately!
    let liveCalibration: MobileCalibrationConfig = {
      version: 2,
      updatedAt: '2026-12-06T07:00:00.000Z',
      platforms: {
        shopee: {
          roles: {
            create: ['com.shopee.id:id/v4_sho_rec_fab'],
            publish: ['exact:Tayangkan Sekarang'],
            profileHandle: ['com.shopee.id:id/v4_me_nick_hdr'],
          },
        },
        tiktok: {
          roles: {
            viewsMetric: ['com.ss.android.ugc.trill:id/custom_v9_views'],
          },
        },
      },
    }

    const afterDiag = diagnosePlatformScreenElements(redesignedShopeeScreen, 'shopee', liveCalibration)
    expect(afterDiag.matchedRoles.create).toBe(true)

    // Account checker reads handle using dynamic profileHandle override.
    const checkerInvoker: MobileToolInvoker = async (_serial, toolName) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return { content: [{ type: 'text', text: redesignedShopeeScreen }] }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }
    const checker = createDefaultDeviceAccountChecker(checkerInvoker, {
      stepDelayMs: 0,
      getCalibration: () => liveCalibration,
    })
    const checkResults = await checker({
      deviceId: 'dev-1',
      deviceName: 'S22',
      deviceSerial: 'RRCT602T43R',
      platforms: ['shopee'],
      reason: 'manual',
    })
    expect(checkResults[0]).toMatchObject({
      platform: 'shopee',
      appInstalled: true,
      loginState: 'logged_in',
      activeHandle: '@toko_galaksi',
    })

    // Upload driver uses dynamic create & publish overrides live.
    let screenStep = 0
    const uploadScreens = [
      redesignedShopeeScreen,
      JSON.stringify([
        {
          ref: '@e10',
          type: 'ImageView',
          text: 'livouupload_01.mp4',
          label: 'livouupload_01.mp4',
          identifier: 'com.shopee.id:id/media_item',
          coordinates: { x: 100, y: 300, width: 200, height: 200 },
        },
      ]),
      JSON.stringify([
        {
          ref: '@e20',
          type: 'Button',
          text: 'Tayangkan Sekarang',
          label: 'Tayangkan Sekarang',
          identifier: 'com.shopee.id:id/v4_submit_xyz',
          coordinates: { x: 800, y: 2100, width: 200, height: 80 },
        },
      ]),
      JSON.stringify([
        {
          ref: '@e30',
          type: 'TextView',
          text: 'Berhasil diterbitkan',
          label: 'Berhasil diterbitkan',
          identifier: 'com.shopee.id:id/toast_ok',
          coordinates: { x: 200, y: 400, width: 400, height: 60 },
        },
      ]),
    ]
    const uploadInvoker: MobileToolInvoker = async (_serial, toolName) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.shopee.id']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        const text = uploadScreens[Math.min(screenStep, uploadScreens.length - 1)]
        screenStep += 1
        return { content: [{ type: 'text', text }] }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }
    const driver = createDefaultMobileMcpUploadDriver(uploadInvoker, {
      stepDelayMs: 0,
      stepJitterMs: 0,
      getCalibration: () => liveCalibration,
    })
    const uploadOutcome = await driver(
      {
        stageId: 'st-1',
        queueId: 'q-1',
        contentId: 'c-1',
        contentCode: 'C-001',
        workspaceId: 'ws-1',
        deviceId: 'dev-1',
        deviceName: 'S22',
        deviceSerial: 'RRCT602T43R',
        slotNumber: 1,
        accountId: 'acc-1',
        expectedUsername: 'toko_galaksi',
        platform: 'shopee',
        caption: '',
        productNames: [],
        scheduledAt: '2026-12-06T07:00:00.000Z',
        claimToken: 'a'.repeat(43),
        fence: 1,
        leaseExpiresAt: '2026-12-06T07:05:00.000Z',
      },
      {
        jobId: 'st-1',
        queueId: 'q-1',
        deviceSerial: 'RRCT602T43R',
        localDir: '/tmp/livou-upload-st-1',
        remoteDir: '/sdcard/DCIM/LivouUpload/st-1',
        items: [
          {
            index: 0,
            objectKey: 'contents/C-001/livouupload_01.mp4',
            kind: 'video',
            fileName: 'livouupload_01.mp4',
            localPath: '/tmp/livouupload_01.mp4',
            remotePath: '/sdcard/DCIM/LivouUpload/st-1/livouupload_01.mp4',
            bytes: 1024,
            sha256: 'b'.repeat(64),
          },
        ],
        cleanup: async () => {},
      },
    )
    expect(uploadOutcome.outcome).toBe('published')

    // Metrics reader honors dynamic viewsMetric resource ID override.
    const metricsInvoker: MobileToolInvoker = async (_serial, toolName) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.ss.android.ugc.trill']) }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify([
                {
                  ref: '@m1',
                  type: 'TextView',
                  text: '4,8rb',
                  label: '',
                  identifier: 'com.ss.android.ugc.trill:id/custom_v9_views',
                },
              ]),
            },
          ],
        }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }
    const reader = createDefaultMobileMetricsReader(metricsInvoker, {
      stepDelayMs: 0,
      getCalibration: () => liveCalibration,
    })
    const readRes = await reader({
      unggahanId: 'u-1',
      deviceId: 'dev-1',
      deviceName: 'S22',
      deviceSerial: 'RRCT602T43R',
      slotNumber: 1,
      platform: 'tiktok',
      expectedUsername: 'claryna.a',
      linkUpload: 'https://www.tiktok.com/@claryna.a/video/123',
    })
    expect(readRes).toEqual({ ok: true, metrics: { views: 4800 } })

    // Mutating liveCalibration takes effect immediately on the next call.
    liveCalibration = { version: 3, updatedAt: null, platforms: {} }
    expect(diagnosePlatformScreenElements(redesignedShopeeScreen, 'shopee', liveCalibration).matchedRoles.create).toBe(false)
  })
})

describe('end-to-end live calibration via /api/agent-mcp/native & connector polling', () => {
  it('exposes the 4 calibration tools on native MCP, diagnoses, saves to DB, streams to connector poll_due_jobs, and resets cleanly', async () => {
    vi.stubEnv('CREDENTIALS_SECRET', 'disposable-live-calibration-secret')
    const db = await createTestDb()
    const origin = 'https://example.test'
    const workspaceId = 'cal-workspace'
    const bridgeId = 'b'.repeat(21)
    const bridgeSecret = 's'.repeat(43)
    const bridgeCredential = `wbridge_${bridgeId}_${bridgeSecret}`
    const bridgeHash = createHash('sha256').update(bridgeCredential).digest('hex')

    const binding: NativeControlBinding = {
      workspaceId,
      organizationId: 'cal-org',
      applicationId: 'cal-app',
      origin,
      platform: 'win32',
      cwd: 'C:\\cal-private',
    }
    const principal = {
      identityId: 'cal-human',
      issuer: 'https://auth.example.test/auth/v1',
      subject: '00000000-0000-4000-8000-000000000010',
      staffId: 'cal-staff',
      applicationId: 'cal-app',
      realm: 'staff' as const,
    }
    const now = Date.now()
    const nowIso = new Date(now).toISOString()

    await db.insert(iamOrganizations).values({ id: 'cal-org', name: 'Cal Org' })
    await db.insert(iamApplications).values({ id: 'cal-app', name: 'Cal App' })
    await db.insert(iamIdentities).values({
      id: principal.identityId,
      issuer: principal.issuer,
      subject: principal.subject,
      realm: 'staff',
      username: 'cal-admin',
      email: 'cal@example.test',
      state: 'provisioned',
    })
    await db.insert(teamMembers).values({
      id: principal.staffId,
      name: 'Cal Admin',
      type: 'human',
      status: 'active',
      accountLevel: 'admin',
      canManageDeviceConnections: true,
      pagePermissions: { '/accounts': 'manage' },
    })
    await db.insert(iamMemberships).values({ organizationId: 'cal-org', identityId: principal.identityId })
    await db.insert(iamGrants).values({
      organizationId: 'cal-org',
      applicationId: 'cal-app',
      identityId: principal.identityId,
    })
    await db.insert(iamPrincipalMappings).values({
      id: 'cal-mapping',
      organizationId: 'cal-org',
      applicationId: 'cal-app',
      identityId: principal.identityId,
      realm: 'staff',
      staffId: principal.staffId,
    })
    await db.insert(workspaces).values({
      id: workspaceId,
      organizationId: 'cal-org',
      applicationId: 'cal-app',
      name: 'Cal Workspace',
    })
    await db.insert(workspaceMembers).values({
      workspaceId,
      organizationId: 'cal-org',
      applicationId: 'cal-app',
      identityId: principal.identityId,
      mappingId: 'cal-mapping',
    })
    await db.insert(workspaceBridges).values({
      id: bridgeId,
      workspaceId,
      hostId: 'cal-host',
      name: 'PC Kantor',
      credentialHash: bridgeHash,
    })
    await db.insert(workspaceDevices).values({
      id: 'cal-s22',
      workspaceId,
      bridgeId,
      serial: 'RRCT602T43R',
      name: 'S22 milik Abang',
      state: 'device',
      lastSeenAt: nowIso,
    })
    await db.insert(agentClients).values({
      workspaceId,
      id: 'cal-client',
      name: 'Antigravity',
      redirectUris: ['http://127.0.0.1/callback'],
    })
    await db.insert(mobileDeviceExecutionLogs).values({
      id: 'log-fail-1',
      workspaceId,
      deviceId: 'cal-s22',
      deviceName: 'S22 milik Abang',
      slotNumber: 1,
      jobKind: 'content_upload',
      targetId: 'stage-fail-1',
      contentId: 'content-1',
      contentCode: 'C-001',
      platform: 'shopee',
      accountUsername: 'toko_galaksi',
      outcome: 'failed',
      failureCode: 'create_entry_not_found',
      failureMessage: 'Tombol buat konten shopee tidak ditemukan di layar HP',
      finishedAt: nowIso,
    })

    const upstreamTools = [
      {
        name: 'mobile_list_elements_on_screen',
        inputSchema: {
          type: 'object' as const,
          properties: { device: { type: 'string' } },
          required: ['device'],
        },
      },
    ]
    await db.insert(nativeMobileSessions).values({
      id: 'cal-connector-session',
      workspaceId,
      bridgeId,
      generation: 1,
      catalogDigest: nativeCatalogDigest(upstreamTools),
      catalogEncrypted: encryptSecret(JSON.stringify(upstreamTools)),
      expiresAt: new Date(now + 24 * 60 * 60_000).toISOString(),
    })

    const verifier = 'cal-verifier-'.repeat(4)
    const authorization = {
      response_type: 'code' as const,
      client_id: 'cal-client',
      redirect_uri: 'http://127.0.0.1:54321/callback',
      resource: agentControlResource(origin),
      scope: AGENT_CONTROL_SCOPE,
      state: 'cal-state',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256' as const,
    }
    const scoped = <T>(run: (tx: DbConnection) => Promise<T>) =>
      db.transaction(async tx => {
        await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
        return run(tx as DbConnection)
      })
    const consent = await scoped(tx =>
      beginAgentConsent(tx, principal, workspaceId, origin, authorization, now, AGENT_CONTROL_SCOPE),
    )
    const decided = await scoped(tx =>
      decideAgentConsent(
        tx,
        principal,
        workspaceId,
        origin,
        { id: consent.id, confirmation: consent.confirmation, decision: 'approved', deviceIds: ['cal-s22'] },
        now,
        AGENT_CONTROL_SCOPE,
      ),
    )
    if (decided.decision !== 'approved') throw new Error('Expected consent approval')
    const [grant] = await db.select().from(agentDelegations).where(eq(agentDelegations.id, decided.delegationId))
    const tokens = await scoped(tx =>
      createAgentTokenFamily(tx, principal, workspaceId, grant.id, origin, now, AGENT_CONTROL_SCOPE),
    )

    const runtime = { binding, user: db, machine: db, authority: db }
    const native = (request: Request) => handleNativeControlGateway(request, runtime, { appDb: db })

    const client = new Client({ name: 'antigravity-calibration-agent', version: '1.0.0' })
    try {
      const transport = new StreamableHTTPClientTransport(new URL(`${origin}/api/agent-mcp/native`), {
        requestInit: { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
        fetch: (url, init) => native(new Request(url, init)),
      })
      await client.connect(transport)

      // Chats that never said goodbye must not keep a new one out; the oldest makes room.
      const [mine] = await db.select().from(nativeMcpClientSessions)
      await db.insert(nativeMcpClientSessions).values(Array.from({ length: MAX_CLIENT_SESSIONS - 1 }, (_, index) => ({
        ...mine, id: `lama-${index}`, handleHash: createHash('sha256').update(`lama-${index}`).digest('hex'),
        createdAt: new Date(now - (index + 1) * 60_000).toISOString(),
      })))
      const another = new Client({ name: 'chat-baru', version: '1.0.0' })
      await another.connect(new StreamableHTTPClientTransport(new URL(`${origin}/api/agent-mcp/native`), {
        requestInit: { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
        fetch: (url, init) => native(new Request(url, init)),
      }))
      await another.close()
      const dropped = await db.select({ id: nativeMcpClientSessions.id }).from(nativeMcpClientSessions).where(isNotNull(nativeMcpClientSessions.revokedAt))
      expect(dropped).toEqual([{ id: `lama-${MAX_CLIENT_SESSIONS - 2}` }])

      // 1. Instructions & tools/list expose calibration capabilities automatically.
      expect(client.getInstructions()).toContain('livou_update_mobile_calibration')
      const listedNames = (await client.listTools()).tools.map(t => t.name)
      expect(listedNames).toEqual([
        'mobile_list_elements_on_screen',
        'livou_get_mobile_calibration',
        'livou_diagnose_mobile_screen',
        'livou_update_mobile_calibration',
        'livou_reset_mobile_calibration',
        'livou_try_phone_flow',
        'livou_get_phone_try',
        'livou_get_phone_flows',
        'livou_start_phone_flow',
        'livou_report_phone_flow_step',
        'livou_save_phone_flow',
        'livou_list_content',
        'livou_list_products',
        'livou_list_accounts',
        'livou_list_uploads',
        'listUnggahanMetricsQueue',
        'reportUnggahanMetrics',
      ])

      // Website data on the same connection: closed for a phone-only approval, open once given.
      const readText = async (name: string, args = {}) =>
        ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text
      expect(await readText('livou_list_products')).toContain('switched off')
      expect(await readText('reportUnggahanMetrics', { id: 'x', metrics: { views: 1 } })).toContain('switched off')
      await setWebsiteAccess(db, grant.id, true)
      await db.insert(products).values([
        { id: 'p1', brand: 'Livou', name: 'Odette Shirt', photoFilename: 'a.jpg', shopeeLink: 'https://s.shopee.co.id/a', picName: 'Rina' },
        { id: 'p2', brand: 'Livou', name: '100% Linen', photoFilename: 'b.jpg', shopeeLink: 'https://s.shopee.co.id/b', picName: 'Rina' },
      ])
      await db.insert(contents).values({ id: 'c1', filename: '', jenis: 'reel', contentCode: '001-R', accountUsername: 'sliceoflivou' })
      await db.insert(contentProducts).values({ id: 'cp1', contentId: 'c1', productId: 'p1', productName: 'Odette Shirt', brand: 'Livou', shopeeLink: 'https://s.shopee.co.id/a', affiliateLink: 'https://s.shopee.co.id/a', position: 1 })
      await db.insert(accounts).values({ id: 'a1', platform: 'tiktok', username: 'sliceoflivou', email: 'rahasia@example.test', passwordEncrypted: 'v1:secret' })
      await db.insert(unggahans).values({ id: 'u1', contentId: 'c1', platform: 'tiktok', socialAccountId: 'a1', linkUpload: 'https://www.tiktok.com/@sliceoflivou/video/1', uploadedAt: '2026-12-16' })
      expect(JSON.parse(await readText('livou_list_products', { search: '100%' }))).toMatchObject([{ name: '100% Linen' }])
      expect(JSON.parse(await readText('livou_list_content'))).toMatchObject([
        { contentCode: '001-R', type: 'reel', account: 'sliceoflivou', products: [{ name: 'Odette Shirt', brand: 'Livou' }] },
      ])
      const listedAccounts = await readText('livou_list_accounts')
      expect(JSON.parse(listedAccounts)).toContainEqual(expect.objectContaining({ platform: 'tiktok', username: 'sliceoflivou' }))
      expect(listedAccounts).not.toMatch(/rahasia|secret|password/i)
      expect(JSON.parse(await readText('livou_list_uploads', { search: '001-R' }))).toMatchObject([
        { contentCode: '001-R', link: 'https://www.tiktok.com/@sliceoflivou/video/1' },
      ])
      expect(await readText('livou_list_products', { limit: 1000 })).toContain('limit')

      // 2. Agent reads current calibration & sees the recent Shopee failure log.
      const overviewRes = await client.callTool({ name: 'livou_get_mobile_calibration', arguments: {} })
      const overview = overviewRes.structuredContent as {
        calibration: MobileCalibrationConfig
        recentFailures: Array<{ failureCode: string; platform: string }>
      }
      expect(overview.calibration.version).toBe(1)
      expect(overview.recentFailures[0]).toMatchObject({
        platform: 'shopee',
        failureCode: 'create_entry_not_found',
      })

      // 3. Agent dry-run tests a candidate Shopee create selector before saving.
      const rawShopeeDump =
        '@e5 ImageButton label="Rekam Video Shopee" id="com.shopee.id:id/sho_fab_v5" at=490,2100 size=100x100'
      const diagBefore = (
        await client.callTool({
          name: 'livou_diagnose_mobile_screen',
          arguments: { platform: 'shopee', elementsText: rawShopeeDump },
        })
      ).structuredContent as { matchedRoles: { create: boolean } }
      expect(diagBefore.matchedRoles.create).toBe(false)

      const diagCandidate = (
        await client.callTool({
          name: 'livou_diagnose_mobile_screen',
          arguments: {
            platform: 'shopee',
            elementsText: rawShopeeDump,
            candidateRoles: { create: ['com.shopee.id:id/sho_fab_v5'] },
          },
        })
      ).structuredContent as { matchedRoles: { create: boolean } }
      expect(diagCandidate.matchedRoles.create).toBe(true)

      // 4. Agent saves calibration live & queues account check.
      const savedRes = (
        await client.callTool({
          name: 'livou_update_mobile_calibration',
          arguments: {
            platform: 'shopee',
            roles: { create: ['com.shopee.id:id/sho_fab_v5'] },
            notes: 'Kalibrasi tombol rekam Shopee v5',
            triggerAccountCheck: true,
          },
        })
      ).structuredContent as { ok: boolean; calibration: MobileCalibrationConfig; queuedDeviceIds: string[] }
      expect(savedRes.ok).toBe(true)
      expect(savedRes.calibration.version).toBe(2)
      expect(savedRes.calibration.platforms.shopee?.roles?.create).toEqual(['com.shopee.id:id/sho_fab_v5'])
      expect(savedRes.queuedDeviceIds).toEqual(['cal-s22'])

      // 5. Office Windows Connector receives the new v2 calibration immediately on its next poll_due_jobs!
      let receivedCalibration: MobileCalibrationConfig | undefined
      const jobsClient = createMobileUploadJobsClient({
        origin,
        credential: bridgeCredential,
        fetch: (url, init) => handleMobileUploadJobsRequest(new Request(url, init), { db }),
        onCalibration: cal => {
          receivedCalibration = cal
        },
      })
      await jobsClient.pollDueJobs(['RRCT602T43R'])
      expect(receivedCalibration?.version).toBe(2)
      expect(receivedCalibration?.platforms.shopee?.roles?.create).toEqual(['com.shopee.id:id/sho_fab_v5'])

      // 6. Agent resets Shopee overrides cleanly back to built-in defaults.
      const resetRes = (
        await client.callTool({
          name: 'livou_reset_mobile_calibration',
          arguments: { platform: 'shopee' },
        })
      ).structuredContent as { ok: boolean; calibration: MobileCalibrationConfig }
      expect(resetRes.ok).toBe(true)
      expect(resetRes.calibration.version).toBe(3)
      expect(resetRes.calibration.platforms.shopee).toBeUndefined()

      // 7. Phone flows (ADR-0097) are limited to the phones the user delegated to this agent.
      await db.insert(workspaceDevices).values({
        id: 'cal-private', workspaceId, bridgeId, serial: 'PRIVATEHP', name: 'HP pribadi', state: 'device',
      })
      const flowsOf = (device: string) =>
        client.callTool({ name: 'livou_get_phone_flows', arguments: { device } })
      expect((await flowsOf('RRCT602T43R')).structuredContent).toMatchObject({
        flows: [
          { platform: 'shopee', kind: 'upload_post', versions: [], run: null },
          { platform: 'shopee', kind: 'read_metrics', versions: [], run: null },
          { platform: 'tiktok', kind: 'upload_post', versions: [], run: null },
          { platform: 'instagram', kind: 'upload_post', versions: [], run: null },
          { platform: 'facebook', kind: 'upload_post', versions: [], run: null },
          { platform: 'tiktok', kind: 'upload_photos', versions: [], run: null },
          { platform: 'instagram', kind: 'upload_photos', versions: [], run: null },
        ],
      })
      expect(await flowsOf('PRIVATEHP')).toMatchObject({
        isError: true,
        structuredContent: { error: 'HP ini tidak termasuk izin agent' },
      })
      await db.insert(mobileFlowRuns).values({
        id: 'run-private', workspaceId, deviceId: 'cal-private', platform: 'shopee', kind: 'read_metrics',
        mode: 'learn', status: 'running', steps: [], actor: 'Claude',
      })
      const foreign = await client.callTool({
        name: 'livou_report_phone_flow_step',
        arguments: { runId: 'run-private', giveUp: true, message: 'berhenti' },
      })
      expect(foreign.isError).toBe(true)
      const [untouched] = await db.select().from(mobileFlowRuns)
      expect(untouched.status).toBe('running')
      expect((await client.callTool({ name: 'livou_get_phone_try', arguments: { runId: 'run-private' } })).isError).toBe(true)

      // The short way: let the phone try, then repair the one step it names from its screen.
      const call = async (name: string, args: Record<string, unknown>) =>
        (await client.callTool({ name, arguments: args })).structuredContent as Record<string, unknown>
      const target = { device: 'RRCT602T43R', platform: 'tiktok', kind: 'upload_post' }
      // No account is linked to this phone, and none is needed. Only a video is.
      expect(await call('livou_try_phone_flow', target)).toMatchObject({ ok: false, error: expect.stringContaining('Belum ada video') })
      await db.update(contents).set({ videoFilename: 'contents/001-R/001-R_01_a.mp4' }).where(eq(contents.id, 'c1'))
      const first = await call('livou_try_phone_flow', target)
      expect(first).toMatchObject({ ok: true, version: 1, basedOn: 'suggestion' })

      const runId = first.runId as string
      const [queued] = await db.select().from(mobileFlowRuns).where(eq(mobileFlowRuns.id, runId))
      // A permission question reaches the agent at once instead of after the full wait.
      const asking = 'Menunggu jawaban di layar HP: "Izinkan TikTok merekam audio?"'
      setTimeout(() => {
        void db.update(mobileFlowRuns).set({
          status: 'running',
          steps: queued.steps.map((step, index) => (index === 0 ? { ...step, status: 'running' as const, message: asking } : step)),
        }).where(eq(mobileFlowRuns.id, runId)).execute()
      }, 200)
      const askedAt = Date.now()
      expect(await call('livou_get_phone_try', { runId })).toMatchObject({
        status: 'running', next: expect.stringContaining('Never answer it yourself'),
      })
      expect(Date.now() - askedAt).toBeLessThan(10_000)
      await db.update(mobileFlowRuns).set({
        status: 'failed',
        message: 'Tidak menemukan tombol',
        failureScreen: 'Button text="Lanjut ya" id=com.ss.android.ugc.trill:id/zz9',
        steps: queued.steps.map((step) => (step.id === 'lanjut-galeri' ? { ...step, status: 'failed' as const, message: 'Tidak menemukan tombol' } : step)),
      }).where(eq(mobileFlowRuns.id, runId))
      const stopped = await call('livou_get_phone_try', { runId })
      expect(stopped).toMatchObject({
        status: 'failed',
        failedStep: { step: { id: 'lanjut-galeri' } },
        screen: expect.stringContaining('Lanjut ya'),
        next: expect.stringContaining('Repair only failedStep'),
      })
      // The same step again: time to look at the phone instead of guessing.
      const [failedRun] = await db.select().from(mobileFlowRuns).where(eq(mobileFlowRuns.id, runId))
      await db.insert(mobileFlowRuns).values({ ...failedRun, id: 'gagal-lagi', createdAt: new Date(Date.parse(failedRun.createdAt) + 1).toISOString() })
      expect(await call('livou_get_phone_try', { runId: 'gagal-lagi' })).toMatchObject({ next: expect.stringContaining('stopped 2 times in a row') })

      const fixed = { id: 'lanjut-galeri', title: 'Lanjut dari galeri', action: { do: 'tap', target: ['com.ss.android.ugc.trill:id/zz9', 'exact:Lanjut ya'] } }
      expect(await call('livou_try_phone_flow', { ...target, fix: [fixed] })).toMatchObject({ ok: true, version: 2, basedOn: 'this_phone' })
      expect(await call('livou_try_phone_flow', { ...target, fix: [{ ...fixed, action: { do: 'tap', target: ['exact:Post'] } }] })).toMatchObject({
        ok: false,
        error: expect.stringContaining('tidak boleh menekan tombol'),
      })
    } finally {
      await client.close()
    }
  })
})
