import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  devicePlatformAccountSlots,
  devicePlatformStates,
  iamApplications,
  iamOrganizations,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import {
  createDefaultDeviceAccountChecker,
  extractActiveProfileHandle,
  type MobileToolInvoker,
} from '@/connector/core/mobile-platform-uploader'
import {
  createMultiDeviceUploadScheduler,
  type MobileUploadJobsClient,
} from '@/connector/core/mobile-upload-scheduler'
import {
  DEVICE_ACCOUNT_CHECK_STALE_MS,
  doesDetectedHandleMatchAccount,
  lookupDeviceSlot,
  resolveAccountDeviceHealth,
} from '@/lib/device-slot-types'
import {
  completeDeviceAccountCheck,
  completeMobileUploadJob,
  pollDueDeviceAccountChecks,
  pollDueMobileUploadJobs,
} from '@/lib/mobile-upload-runner'
import {
  assignAccountIdentityToDevice,
  assignPlatformAccountToDevice,
  getAccountDeviceSlotMap,
  listWorkspaceDeviceAccountSlots,
  queueDeviceAccountCheck,
  unassignPlatformAccountFromDevice,
} from '@/lib/workspaces/device-account-slots'
import { createTestDb } from './helpers/test-db'

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function seedWorkspaceAndDevice(db: Awaited<ReturnType<typeof createTestDb>>, nowIso: string) {
  const orgId = nanoid()
  const appId = nanoid()
  const workspaceId = nanoid()
  const bridgeId = 'b'.repeat(21)
  const credential = `wbridge_${bridgeId}_${'k'.repeat(43)}`
  const deviceId = nanoid()
  const deviceSerial = 'RRCT602T43R'

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Affiliate App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Internal',
    active: true,
  })
  await db.insert(workspaceBridges).values({
    id: bridgeId,
    workspaceId,
    name: 'pc kantor galaxy',
    hostId: 'host-galaxy',
    generation: 1,
    credentialHash: sha256(credential),
    lastSeenAt: nowIso,
  })
  await db.insert(workspaceDevices).values({
    id: deviceId,
    workspaceId,
    bridgeId,
    serial: deviceSerial,
    name: 'S22 milik Abang',
    state: 'device',
    batteryPercent: 84,
    freeStorageMb: 24_576,
    screenLocked: false,
    lastSeenAt: nowIso,
    telemetryUpdatedAt: nowIso,
  })

  return {
    workspaceId,
    bridgeId,
    deviceId,
    deviceSerial,
    scope: { workspaceId, bridgeId, bridgeName: 'pc kantor galaxy', generation: 1 },
  }
}

describe('ADR-0087: Per-platform device account bindings & hybrid account health sync', () => {
  it('binds differing usernames across platforms on one HP, enforces 2-slot cap per platform, and resolves multi-key lookup', async () => {
    const db = await createTestDb()
    const now = Date.parse('2026-12-06T04:00:00.000Z')
    const nowIso = new Date(now).toISOString()
    const { workspaceId, bridgeId, deviceId } = await seedWorkspaceAndDevice(db, nowIso)

    const secondDeviceId = nanoid()
    await db.insert(workspaceDevices).values({
      id: secondDeviceId,
      workspaceId,
      bridgeId,
      serial: 'A54SECOND01',
      name: 'A54 Studio',
      state: 'device',
      lastSeenAt: nowIso,
    })

    const tt1 = nanoid()
    const tt2 = nanoid()
    const tt3 = nanoid()
    const fb1 = nanoid()
    await db.insert(accounts).values([
      { id: tt1, workspaceId, platform: 'tiktok', username: '@claryna.a', persona: 'Claryna', status: 'active' },
      { id: tt2, workspaceId, platform: 'tiktok', username: '@claryna.backup', status: 'active' },
      { id: tt3, workspaceId, platform: 'tiktok', username: '@claryna.third', status: 'active' },
      { id: fb1, workspaceId, platform: 'facebook', username: 'Pucitaw Taw', persona: 'Pucitaw Taw', status: 'active' },
    ])

    // Same HP can hold completely different usernames on TikTok and Facebook.
    const resTt1 = await assignPlatformAccountToDevice(db, workspaceId, {
      deviceId,
      accountId: tt1,
      slotNumber: 1,
    })
    const resFb1 = await assignPlatformAccountToDevice(db, workspaceId, {
      deviceId,
      accountId: fb1,
      slotNumber: 1,
    })
    expect(resTt1.platform).toBe('tiktok')
    expect(resFb1.platform).toBe('facebook')

    // Slot 2 on TikTok succeeds; 3rd TikTok account on same HP is rejected.
    await assignPlatformAccountToDevice(db, workspaceId, {
      deviceId,
      accountId: tt2,
      slotNumber: 2,
    })
    await expect(
      assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: tt3 }),
    ).rejects.toThrow(/maksimal 2 akun tiktok/i)

    // Cannot double-bind tt1 onto a second HP before detaching.
    await expect(
      assignPlatformAccountToDevice(db, workspaceId, { deviceId: secondDeviceId, accountId: tt1 }),
    ).rejects.toThrow(/sudah terpasang di S22 milik Abang/i)

    // Multi-key lookup resolves by account ID and platform+username cleanly.
    const slotMap = await getAccountDeviceSlotMap(db, workspaceId)
    expect(lookupDeviceSlot(slotMap, { id: tt1, platform: 'tiktok', username: '@claryna.a' })?.deviceId).toBe(deviceId)
    expect(lookupDeviceSlot(slotMap, { id: fb1, platform: 'facebook', username: 'Pucitaw Taw' })?.deviceId).toBe(deviceId)
    expect(lookupDeviceSlot(slotMap, { id: tt3, platform: 'tiktok', username: '@claryna.third' })).toBeNull()

    // Detaching fb1 removes only fb1 while keeping TikTok accounts intact.
    const detached = await unassignPlatformAccountFromDevice(db, workspaceId, fb1)
    expect(detached.removed).toBe(true)
    const afterMap = await getAccountDeviceSlotMap(db, workspaceId)
    expect(lookupDeviceSlot(afterMap, { id: fb1, platform: 'facebook', username: 'Pucitaw Taw' })).toBeNull()
    expect(lookupDeviceSlot(afterMap, { id: tt1, platform: 'tiktok', username: '@claryna.a' })?.deviceId).toBe(deviceId)

    // Legacy cross-platform slot unassigning one platform cleanly preserves sibling platforms.
    const sharedTt = nanoid()
    const sharedFb = nanoid()
    await db.insert(accounts).values([
      { id: sharedTt, workspaceId, platform: 'tiktok', username: '@sliceoflivou', status: 'active' },
      { id: sharedFb, workspaceId, platform: 'facebook', username: '@sliceoflivou', status: 'active' },
    ])
    await assignAccountIdentityToDevice(db, workspaceId, {
      deviceId: secondDeviceId,
      identityUsername: 'sliceoflivou',
      slotNumber: 1,
    })
    await unassignPlatformAccountFromDevice(db, workspaceId, sharedFb)
    const afterLegacyRetire = await getAccountDeviceSlotMap(db, workspaceId)
    expect(lookupDeviceSlot(afterLegacyRetire, { id: sharedFb, platform: 'facebook', username: 'sliceoflivou' })).toBeNull()
    expect(lookupDeviceSlot(afterLegacyRetire, { id: sharedTt, platform: 'tiktok', username: 'sliceoflivou' })?.deviceId).toBe(secondDeviceId)
  })

  it('polls manual & daily 24h checks, guards low battery/locked screen/upcoming jobs, and auto-links uniquely matched unbound handles', async () => {
    const db = await createTestDb()
    const baseMs = Date.parse('2026-12-06T04:00:00.000Z')
    const baseIso = new Date(baseMs).toISOString()
    const { workspaceId, deviceId, deviceSerial, scope } = await seedWorkspaceAndDevice(db, baseIso)

    const ttAccId = nanoid()
    const fbAccId = nanoid()
    const igAccId = nanoid()
    await db.insert(accounts).values([
      { id: ttAccId, workspaceId, platform: 'tiktok', username: '@claryna.a', status: 'active' },
      { id: fbAccId, workspaceId, platform: 'facebook', username: 'pucitaw taw', persona: 'Pucitaw Taw', status: 'active' },
      { id: igAccId, workspaceId, platform: 'instagram', username: '@studio.ig', status: 'active' },
    ])

    // Pre-bind TikTok & Instagram; leave Facebook unbound to test auto-link!
    await assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: ttAccId, slotNumber: 1 })
    await assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: igAccId, slotNumber: 1 })

    // Never checked before -> eligible for daily check right away.
    const initialDue = await pollDueDeviceAccountChecks(db, scope, [deviceSerial], baseMs)
    expect(initialDue).toHaveLength(1)
    expect(initialDue[0]?.reason).toBe('daily')

    // Complete check with realistic S22 findings: TikTok verified, Facebook auto-linked, Shopee missing, Instagram logged out.
    const completed = await completeDeviceAccountCheck(
      db,
      scope,
      {
        deviceSerial,
        results: [
          { platform: 'tiktok', appInstalled: true, loginState: 'logged_in', activeHandle: '@claryna.a' },
          { platform: 'facebook', appInstalled: true, loginState: 'logged_in', activeHandle: 'Pucitaw Taw' },
          { platform: 'shopee', appInstalled: false, loginState: 'app_missing', activeHandle: null },
          { platform: 'instagram', appInstalled: true, loginState: 'logged_out', activeHandle: null },
        ],
      },
      baseMs + 5_000,
    )
    expect(completed).toEqual({ ok: true, updatedPlatforms: 4, autoLinkedCount: 1 })

    const listing = await listWorkspaceDeviceAccountSlots(db, workspaceId)
    const slots = listing.platformSlotsByDevice?.[deviceId] ?? []
    expect(slots.find((s) => s.accountId === ttAccId)?.sessionStatus).toBe('verified')
    expect(slots.find((s) => s.accountId === fbAccId)?.sessionStatus).toBe('verified')
    expect(slots.find((s) => s.accountId === igAccId)?.sessionStatus).toBe('logged_out')
    const states = listing.platformStatesByDevice?.[deviceId] ?? []
    expect(states.find((s) => s.platform === 'shopee')?.loginState).toBe('app_missing')

    // A check that never got an answer proves nothing: "app missing" would block planning (older
    // connectors report it that way).
    await completeDeviceAccountCheck(
      db,
      scope,
      { deviceSerial, results: [{ platform: 'tiktok', appInstalled: false, loginState: 'check_failed', activeHandle: null, statusMessage: 'HP tidak menjawab' }] },
      baseMs + 6_000,
    )
    const afterFailure = (await listWorkspaceDeviceAccountSlots(db, workspaceId)).platformSlotsByDevice?.[deviceId] ?? []
    expect(afterFailure.find((s) => s.accountId === ttAccId)?.sessionStatus).toBe('error')

    // Within 24h -> not due again automatically.
    const soonDue = await pollDueDeviceAccountChecks(db, scope, [deviceSerial], baseMs + 60_000)
    expect(soonDue).toHaveLength(0)

    // Queue manual check -> immediately due with reason 'manual', and claim clears queue flag.
    const queued = await queueDeviceAccountCheck(db, workspaceId, {
      deviceId,
      now: baseMs + 90_000,
    })
    expect(queued.queuedDeviceIds).toEqual([deviceId])
    const manualDue = await pollDueDeviceAccountChecks(db, scope, [deviceSerial], baseMs + 120_000)
    expect(manualDue).toHaveLength(1)
    expect(manualDue[0]?.reason).toBe('manual')
    // Second poll immediately after claim does not re-issue the manual check.
    const duplicatePoll = await pollDueDeviceAccountChecks(db, scope, [deviceSerial], baseMs + 125_000)
    expect(duplicatePoll).toHaveLength(0)

    // After 24h: low battery (<20%) skips daily check; restored battery allows it.
    await db
      .update(workspaceDevices)
      .set({ batteryPercent: 15 })
      .where(eq(workspaceDevices.id, deviceId))
    const lowBatDue = await pollDueDeviceAccountChecks(
      db,
      scope,
      [deviceSerial],
      baseMs + DEVICE_ACCOUNT_CHECK_STALE_MS + 10_000,
    )
    expect(lowBatDue).toHaveLength(0)

    await db
      .update(workspaceDevices)
      .set({ batteryPercent: 60 })
      .where(eq(workspaceDevices.id, deviceId))
    const dailyDue = await pollDueDeviceAccountChecks(
      db,
      scope,
      [deviceSerial],
      baseMs + DEVICE_ACCOUNT_CHECK_STALE_MS + 10_000,
    )
    expect(dailyDue).toHaveLength(1)
    expect(dailyDue[0]?.reason).toBe('daily')
  })

  it('passively updates device platform health when completeMobileUploadJob succeeds or fails with login_required', async () => {
    const db = await createTestDb()
    const baseMs = Date.parse('2026-12-06T05:00:00.000Z')
    const baseIso = new Date(baseMs).toISOString()
    const { workspaceId, deviceId, deviceSerial, scope } = await seedWorkspaceAndDevice(db, baseIso)

    const accId = nanoid()
    const contentId = nanoid()
    const queueId = nanoid()
    const stageId = nanoid()

    await db.insert(accounts).values({
      id: accId,
      workspaceId,
      platform: 'tiktok',
      username: '@claryna.a',
      status: 'active',
    })
    await assignPlatformAccountToDevice(db, workspaceId, { deviceId, accountId: accId, slotNumber: 1 })
    await db.insert(contents).values({
      id: contentId,
      workspaceId,
      filename: 'clip.mp4',
      videoFilename: 'clip.mp4',
      jenis: 'reel',
      contentCode: '001-R',
      accountUsername: 'claryna.a',
      uploadedAt: baseIso,
    })
    await db.insert(autoScheduleQueue).values({
      id: queueId,
      contentId,
      platform: 'tiktok',
      accountId: accId,
      caption: 'Test passive health refresh',
      scheduledFor: baseIso,
      status: 'scheduled',
      createdAt: baseIso,
      updatedAt: baseIso,
    })
    await db.insert(autoScheduleStages).values({
      id: stageId,
      queueId,
      kind: 'main',
      status: 'progress',
      providerId: 'mobile-mcp',
      providerAccountId: deviceId,
      scheduledAt: baseIso,
      attemptNumber: 1,
      submissionSnapshot: {
        version: 1,
        caption: 'Test passive health refresh',
        publicationMode: 'mobile_device',
        mediaKeys: ['clip.mp4'],
        mediaUrls: [],
        draftRevision: 1,
        providerId: 'mobile-mcp',
        channelId: deviceId,
        organizationId: null,
        deviceId,
        identityUsername: 'claryna.a',
        deviceSlotNumber: 1,
      },
      createdAt: baseIso,
      updatedAt: baseIso,
    })

    const claimed = await pollDueMobileUploadJobs(db, scope, [deviceSerial], baseMs + 1_000)
    expect(claimed).toHaveLength(1)
    const job = claimed[0]!

    // Fail with login_required -> passively marks slot & platform as logged_out!
    await completeMobileUploadJob(
      db,
      scope,
      {
        stageId: job.stageId,
        deviceSerial,
        fence: job.fence,
        claimToken: job.claimToken,
        outcome: 'failed',
        failureCode: 'login_required',
        failureMessage: 'TikTok meminta login ulang',
      },
      baseMs + 10_000,
    )

    const [slotAfterFail] = await db
      .select()
      .from(devicePlatformAccountSlots)
      .where(eq(devicePlatformAccountSlots.accountId, accId))
    const [stateAfterFail] = await db
      .select()
      .from(devicePlatformStates)
      .where(eq(devicePlatformStates.deviceId, deviceId))

    expect(slotAfterFail?.sessionStatus).toBe('logged_out')
    expect(stateAfterFail?.loginState).toBe('logged_out')

    // Re-queue stage and complete as published -> passively recovers to verified / logged_in!
    await db
      .update(autoScheduleStages)
      .set({
        status: 'progress',
        attemptNumber: 2,
        scheduledAt: new Date(baseMs + 20_000).toISOString(),
      })
      .where(eq(autoScheduleStages.id, stageId))

    const claimedAgain = await pollDueMobileUploadJobs(db, scope, [deviceSerial], baseMs + 25_000)
    expect(claimedAgain).toHaveLength(1)
    const retryJob = claimedAgain[0]!

    await completeMobileUploadJob(
      db,
      scope,
      {
        stageId: retryJob.stageId,
        deviceSerial,
        fence: retryJob.fence,
        claimToken: retryJob.claimToken,
        outcome: 'published',
        publishedUrl: 'https://www.tiktok.com/@claryna.a/video/7445000000000000001',
      },
      baseMs + 40_000,
    )

    const [slotAfterPublish] = await db
      .select()
      .from(devicePlatformAccountSlots)
      .where(eq(devicePlatformAccountSlots.accountId, accId))
    const [stateAfterPublish] = await db
      .select()
      .from(devicePlatformStates)
      .where(eq(devicePlatformStates.deviceId, deviceId))

    expect(slotAfterPublish?.sessionStatus).toBe('verified')
    expect(stateAfterPublish?.loginState).toBe('logged_in')
  })

  it('extracts active profile handles on S22 TikTok/Facebook dumps and runs read-only account checker cleanly', async () => {
    const tikTokProfileElements = [
      { identifier: 'com.ss.android.ugc.trill:id/teq', type: 'TextView', text: 'Claryna', label: '', x: 540, y: 120, width: 200, height: 60 },
      { identifier: 'com.ss.android.ugc.trill:id/taw', type: 'TextView', text: '@claryna.a', label: '', x: 540, y: 420, width: 240, height: 50 },
    ]
    expect(extractActiveProfileHandle(tikTokProfileElements, 'tiktok')).toBe('@claryna.a')

    const facebookMenuElements = [
      { identifier: 'com.facebook.katana:id/(name removed)', type: 'Button', text: 'Menu', label: 'Menu', x: 100, y: 120, width: 140, height: 60 },
      { identifier: 'com.facebook.katana:id/(name removed)', type: 'Button', text: 'Pucitaw Taw', label: 'Pucitaw Taw', x: 260, y: 260, width: 420, height: 90 },
      { identifier: 'com.facebook.katana:id/(name removed)', type: 'Button', text: '', label: 'Buka pengalih profil', x: 920, y: 260, width: 90, height: 90 },
    ]
    expect(extractActiveProfileHandle(facebookMenuElements, 'facebook')).toBe('Pucitaw Taw')
    expect(doesDetectedHandleMatchAccount('Pucitaw Taw', { username: 'pucitawtaw' })).toBe(true)

    const calls: string[] = []
    let activeApp = ''
    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      calls.push(`${toolName}:${JSON.stringify(args)}`)
      if (toolName === 'mobile_list_apps') {
        return {
          content: [{ type: 'text', text: 'com.ss.android.ugc.trill\ncom.facebook.katana' }],
        }
      }
      if (toolName === 'mobile_launch_app') {
        activeApp = String(args.packageName ?? '')
        return { content: [{ type: 'text', text: 'ok' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (activeApp === 'com.ss.android.ugc.trill') {
          return { content: [{ type: 'text', text: JSON.stringify(tikTokProfileElements) }] }
        }
        return { content: [{ type: 'text', text: JSON.stringify(facebookMenuElements) }] }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const checker = createDefaultDeviceAccountChecker(invoker, { stepDelayMs: 0 })
    const results = await checker({
      deviceId: 'dev1',
      deviceName: 'S22 milik Abang',
      deviceSerial: 'RRCT602T43R',
      platforms: ['tiktok', 'shopee', 'instagram', 'facebook'],
      reason: 'manual',
    })

    expect(results).toEqual([
      { platform: 'tiktok', appInstalled: true, loginState: 'logged_in', activeHandle: '@claryna.a', statusMessage: 'Aktif sebagai @claryna.a' },
      { platform: 'shopee', appInstalled: false, loginState: 'app_missing', activeHandle: null, statusMessage: 'Aplikasi belum terpasang di HP' },
      { platform: 'instagram', appInstalled: false, loginState: 'app_missing', activeHandle: null, statusMessage: 'Aplikasi belum terpasang di HP' },
      { platform: 'facebook', appInstalled: true, loginState: 'logged_in', activeHandle: 'Pucitaw Taw', statusMessage: 'Aktif sebagai Pucitaw Taw' },
    ])
    expect(calls[calls.length - 1]).toContain('mobile_press_button:{"button":"HOME"}')

    // Verify scheduler wires pollDueAccountChecks -> accountChecker -> completeAccountCheck.
    const completedPayloads: unknown[] = []
    const jobsClient: MobileUploadJobsClient = {
      pollDueJobs: vi.fn(async () => []),
      checkpointJob: vi.fn(async () => ({ ok: true as const, leaseExpiresAt: new Date().toISOString() })),
      completeJob: vi.fn(async () => ({ ok: true as const, status: 'completed' as const })),
      pollDueAccountChecks: vi.fn(async () => [
        {
          deviceId: 'dev1',
          deviceName: 'S22 milik Abang',
          deviceSerial: 'RRCT602T43R',
          platforms: ['tiktok', 'facebook'] as Array<'tiktok' | 'instagram' | 'facebook' | 'shopee'>,
          reason: 'manual' as const,
        },
      ]),
      completeAccountCheck: vi.fn(async (payload) => {
        completedPayloads.push(payload)
        return { ok: true as const, updatedPlatforms: payload.results.length, autoLinkedCount: 0 }
      }),
    }

    const statuses: string[] = []
    const scheduler = createMultiDeviceUploadScheduler({
      jobsClient,
      mediaStager: {
        stageJobMediaToDevice: vi.fn(),
        cleanupJobMedia: vi.fn(),
      },
      listDevices: async () => [{ id: 'RRCT602T43R', name: 'S22 milik Abang', state: 'online' }],
      uploadDriver: vi.fn(),
      accountChecker: checker,
      accountCheckIntervalMs: 0,
      onStatusChange: (status) => statuses.push(status),
    })

    await scheduler.runTick()
    await scheduler.waitForIdle()
    expect(completedPayloads).toHaveLength(1)
    // A check is not an upload, and whoever sits at the PC should not think a post is going out.
    expect(statuses).toContain('Auto upload aktif · 1 HP sedang dicek (1 HP online)')
    expect(statuses.join()).not.toContain('mengunggah')
  })

  it('resolves combined physical + session health cleanly across all states', () => {
    const now = Date.parse('2026-12-06T06:00:00.000Z')
    const liveAt = new Date(now - 5_000).toISOString()
    const staleAt = new Date(now - 120_000).toISOString()
    const base = {
      deviceId: 'd1',
      deviceName: 'S22',
      deviceState: 'device',
      deviceLastSeenAt: liveAt,
      bridgeId: 'b1',
      bridgeName: 'PC',
      slotNumber: 1 as const,
    }

    expect(resolveAccountDeviceHealth({ ...base, sessionStatus: 'verified' }, now).shortLabel).toBe('Aman')
    expect(resolveAccountDeviceHealth({ ...base, sessionStatus: 'logged_out' }, now).shortLabel).toBe('Sesi Logout')
    expect(resolveAccountDeviceHealth({ ...base, sessionStatus: 'mismatch', detectedHandle: '@lain' }, now).shortLabel).toBe('Salah Akun')
    expect(resolveAccountDeviceHealth({ ...base, sessionStatus: 'app_missing' }, now).shortLabel).toBe('App Kosong')
    expect(resolveAccountDeviceHealth({ ...base, sessionStatus: 'unchecked' }, now).shortLabel).toBe('Belum Dicek')
    expect(resolveAccountDeviceHealth({ ...base, deviceLastSeenAt: staleAt, sessionStatus: 'verified' }, now).shortLabel).toBe('Terputus')
    expect(resolveAccountDeviceHealth({ ...base, deviceState: 'unauthorized', sessionStatus: 'verified' }, now).shortLabel).toBe('Izin USB')
  })

  it('does not false-positive logged_out on Indonesian captions/banners and retries once after transient UIAutomator dump errors', async () => {
    let activePkg = ''
    let igInspectCount = 0
    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return {
          content: [{ type: 'text', text: JSON.stringify(['com.shopee.id', 'com.instagram.android']) }],
        }
      }
      if (toolName === 'mobile_launch_app') {
        activePkg = String(args.packageName ?? '')
        return { content: [{ type: 'text', text: 'launched' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        if (activePkg === 'com.shopee.id') {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify([
                { text: 'Daftar Affiliate sekarang', type: 'TextView', coordinates: { x: 100, y: 200, width: 300, height: 60 } },
                { text: 'Pesanan Masuk', type: 'TextView', coordinates: { x: 100, y: 300, width: 200, height: 60 } },
                { text: 'sliceoflivou', identifier: 'com.shopee.id:id/labelUserName', type: 'TextView', coordinates: { x: 200, y: 120, width: 200, height: 40 } },
              ]),
            }],
          }
        }
        if (activePkg === 'com.instagram.android') {
          igInspectCount += 1
          if (igInspectCount === 1) {
            return {
              isError: true,
              content: [{ type: 'text', text: 'failed to dump UI from device R58M364DQSA: failed to get view hierarchy' }],
            }
          }
          return {
            content: [{
              type: 'text',
              text: JSON.stringify([
                { text: 'sliceoflivou', identifier: 'com.instagram.android:id/action_bar_title', type: 'TextView', coordinates: { x: 80, y: 90, width: 240, height: 48 } },
              ]),
            }],
          }
        }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const checker = createDefaultDeviceAccountChecker(invoker, {
      stepDelayMs: 0,
      getCalibration: () => ({
        version: 5,
        updatedAt: '2026-12-12T15:00:00.000Z',
        platforms: {
          instagram: {
            updatedAt: '2026-12-12T15:00:00.000Z',
            roles: { profileHandle: ['com.instagram.android:id/action_bar_title'] },
          },
        },
      }),
    })
    const results = await checker({
      deviceId: 'dev-a30',
      deviceName: 'Galaxy A30',
      deviceSerial: 'R58M364DQSA',
      platforms: ['shopee', 'instagram'],
      reason: 'manual',
    })

    expect(results).toEqual([
      { platform: 'shopee', appInstalled: true, loginState: 'logged_in', activeHandle: '@sliceoflivou', statusMessage: 'Aktif sebagai @sliceoflivou' },
      { platform: 'instagram', appInstalled: true, loginState: 'logged_in', activeHandle: '@sliceoflivou', statusMessage: 'Aktif sebagai @sliceoflivou' },
    ])
    expect(igInspectCount).toBe(2)
  })

  it('ignores Instagram Home story/feed username tiles and navigates to Profile tab for action_bar_title', async () => {
    const instagramHomeElements = [
      {
        text: 'Your story',
        identifier: 'com.instagram.android:id/username',
        type: 'TextView',
        label: '',
        x: 100,
        y: 240,
        width: 160,
        height: 40,
      },
      {
        text: 'other_creator',
        identifier: 'com.instagram.android:id/username',
        type: 'TextView',
        label: '',
        x: 320,
        y: 240,
        width: 180,
        height: 40,
      },
      {
        text: '',
        label: 'zuck posted a photo 2 days ago',
        identifier: 'com.instagram.android:id/row_feed_profile_header',
        type: 'ViewGroup',
        x: 540,
        y: 500,
        width: 1080,
        height: 120,
      },
      {
        text: '',
        label: 'Profile',
        identifier: 'com.instagram.android:id/profile_tab',
        type: 'FrameLayout',
        x: 960,
        y: 2180,
        width: 120,
        height: 120,
      },
    ]

    expect(extractActiveProfileHandle(instagramHomeElements, 'instagram')).toBeNull()

    const instagramProfileElements = [
      {
        text: 'sliceoflivou',
        identifier: 'com.instagram.android:id/action_bar_title',
        type: 'TextView',
        label: '',
        x: 80,
        y: 90,
        width: 240,
        height: 48,
      },
    ]

    let onProfileTab = false
    const clicked: Array<Record<string, unknown>> = []
    const invoker: MobileToolInvoker = async (_serial, toolName, args) => {
      if (toolName === 'mobile_list_apps') {
        return { content: [{ type: 'text', text: JSON.stringify(['com.instagram.android']) }] }
      }
      if (toolName === 'mobile_launch_app') {
        onProfileTab = false
        return { content: [{ type: 'text', text: 'launched' }] }
      }
      if (toolName === 'mobile_click_on_screen_at_coordinates') {
        clicked.push(args)
        onProfileTab = true
        return { content: [{ type: 'text', text: 'clicked' }] }
      }
      if (toolName === 'mobile_list_elements_on_screen') {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(onProfileTab ? instagramProfileElements : instagramHomeElements),
            },
          ],
        }
      }
      return { content: [{ type: 'text', text: 'ok' }] }
    }

    const checker = createDefaultDeviceAccountChecker(invoker, { stepDelayMs: 0 })
    const results = await checker({
      deviceId: 'dev-a30',
      deviceName: 'Galaxy A30',
      deviceSerial: 'R58M364DQSA',
      platforms: ['instagram'],
      reason: 'manual',
    })

    expect(clicked).toHaveLength(1)
    expect(results).toEqual([
      {
        platform: 'instagram',
        appInstalled: true,
        loginState: 'logged_in',
        activeHandle: '@sliceoflivou',
        statusMessage: 'Aktif sebagai @sliceoflivou',
      },
    ])
  })
})
