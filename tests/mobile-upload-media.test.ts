import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rm, utimes, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { and, eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  accounts,
  autoSchedulePublications,
  autoScheduleStages,
  contentSlides,
  contents,
  iamApplications,
  iamOrganizations,
  workspaceBridges,
  workspaceDevices,
  workspaces,
} from '@/db/schema'
import { createMobileMediaStager, sweepStaleLocalStaging, type AdbCommandRunner } from '@/connector/core/mobile-media-transfer'
import { ensureQueueRowForPlatform } from '@/lib/api-auto-schedule'
import { handleMobileUploadMediaRequest } from '@/lib/mobile-upload-media'
import { dispatchQueueMain } from '@/lib/provider-dispatch'
import type { MediaStreamObject } from '@/lib/r2'
import { assignAccountIdentityToDevice } from '@/lib/workspaces/device-account-slots'
import { proxy } from '@/proxy'
import { createTestDb } from './helpers/test-db'

type TestDb = Awaited<ReturnType<typeof createTestDb>>

const tempDirs: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

function bytesStream(bytes: Uint8Array, contentType: string, contentLength?: number): MediaStreamObject {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  return { body, contentType, contentLength: contentLength ?? bytes.byteLength }
}

async function seedBridgeAndScheduledCarousel(db: TestDb) {
  const nowIso = new Date().toISOString()
  const orgId = 'org-media-1'
  const appId = 'app-media-1'
  const workspaceId = 'ws-media-1'
  const bridgeAId = 'A'.repeat(21)
  const bridgeBId = 'B'.repeat(21)
  const tokenA = `wbridge_${bridgeAId}_${'a'.repeat(43)}`
  const tokenB = `wbridge_${bridgeBId}_${'b'.repeat(43)}`

  await db.insert(iamOrganizations).values({ id: orgId, name: 'Livou Media Org' })
  await db.insert(iamApplications).values({ id: appId, name: 'Livou App' })
  await db.insert(workspaces).values({
    id: workspaceId,
    organizationId: orgId,
    applicationId: appId,
    name: 'Livou Office',
    active: true,
  })
  await db.insert(workspaceBridges).values([
    {
      id: bridgeAId,
      workspaceId,
      name: 'Windows PC A',
      hostId: 'host-pc-a',
      credentialHash: sha256(tokenA),
      lastSeenAt: nowIso,
    },
    {
      id: bridgeBId,
      workspaceId,
      name: 'Windows PC B',
      hostId: 'host-pc-b',
      credentialHash: sha256(tokenB),
      lastSeenAt: nowIso,
    },
  ])
  await db.insert(workspaceDevices).values([
    {
      id: 'dev-a',
      workspaceId,
      bridgeId: bridgeAId,
      serial: 'ANDROID-SERIAL-A',
      name: 'HP A',
      state: 'device',
      lastSeenAt: nowIso,
    },
    {
      id: 'dev-b',
      workspaceId,
      bridgeId: bridgeBId,
      serial: 'ANDROID-SERIAL-B',
      name: 'HP B',
      state: 'device',
      lastSeenAt: nowIso,
    },
  ])
  await db.insert(accounts).values({
    id: 'acc-ig',
    platform: 'instagram',
    username: 'sliceoflivou',
  })
  await assignAccountIdentityToDevice(db, workspaceId, {
    deviceId: 'dev-a',
    identityUsername: 'sliceoflivou',
    slotNumber: 1,
  })

  const photoKey = 'contents/001-C/001-C_01_cover123.jpg'
  const videoKey = 'contents/001-C/001-C_02_clip456.mp4'
  await db.insert(contents).values({
    id: 'content-carousel',
    contentCode: '001-C',
    jenis: 'carousel',
    filename: photoKey,
    accountUsername: 'sliceoflivou',
  })
  await db.insert(autoSchedulePublications).values({
    id: 'pub-carousel',
    contentId: 'content-carousel',
    caption: 'Carousel siap upload ke HP',
    commentText: '',
    commentBlocks: [],
    revision: 1,
  })

  const queueId = await ensureQueueRowForPlatform(db, 'content-carousel', 'instagram')
  if (!queueId) throw new Error('Expected queue row')
  const scheduled = await dispatchQueueMain(db, queueId, 1, '2099-11-03T09:00:00+07:00')
  if (!scheduled.ok) throw new Error(scheduled.error)

  // New carousels are refused for phones; the media bridge must still serve multi-file snapshots.
  await db.insert(contentSlides).values({
    id: 'slide-2',
    contentId: 'content-carousel',
    filename: videoKey,
    position: 2,
  })
  const [stage] = await db
    .select()
    .from(autoScheduleStages)
    .where(and(eq(autoScheduleStages.queueId, queueId), eq(autoScheduleStages.kind, 'main')))
  await db
    .update(autoScheduleStages)
    .set({ submissionSnapshot: { ...stage!.submissionSnapshot!, mediaKeys: [photoKey, videoKey] } })
    .where(eq(autoScheduleStages.id, stage!.id))

  return { tokenA, tokenB, queueId, photoKey, videoKey, serialA: 'ANDROID-SERIAL-A' }
}

describe('proxy exemption for mobile upload media', () => {
  it('opens only exact /api/internal-mobile-upload/media and blocks subpaths with 401', async () => {
    vi.stubEnv('SESSION_SECRET', 'synthetic-session-secret')
    const exact = await proxy(new NextRequest('https://app.example.test/api/internal-mobile-upload/media?queueId=q1'))
    expect(exact.status).toBe(200)
    const extra = await proxy(new NextRequest('https://app.example.test/api/internal-mobile-upload/media/extra'))
    expect(extra.status).toBe(401)
  })
})

describe('GET /api/internal-mobile-upload/media bridge authorization', () => {
  it('enforces bridge credentials and isolates media manifests across bridges', async () => {
    const db = await createTestDb()
    const { tokenA, tokenB, queueId, photoKey, videoKey, serialA } = await seedBridgeAndScheduledCarousel(db)

    const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
    const videoBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 9, 8, 7])
    const readStream = vi.fn(async (key: string): Promise<MediaStreamObject | null> => {
      if (key === photoKey) return bytesStream(photoBytes, 'image/jpeg')
      if (key === videoKey) return bytesStream(videoBytes, 'video/mp4')
      return null
    })

    // Missing or invalid token -> 401
    const unauth = await handleMobileUploadMediaRequest(
      new Request(`https://app.example.test/api/internal-mobile-upload/media?queueId=${queueId}`),
      { db, readStream, storageConfigured: () => true },
    )
    expect(unauth.status).toBe(401)

    // Bridge B cannot read media scheduled for a device on Bridge A -> 404
    const crossBridge = await handleMobileUploadMediaRequest(
      new Request(`https://app.example.test/api/internal-mobile-upload/media?queueId=${queueId}`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { db, readStream, storageConfigured: () => true },
    )
    expect(crossBridge.status).toBe(404)

    // Bridge A fetches manifest
    const manifestRes = await handleMobileUploadMediaRequest(
      new Request(`https://app.example.test/api/internal-mobile-upload/media?queueId=${queueId}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
      { db, readStream, storageConfigured: () => true },
    )
    expect(manifestRes.status).toBe(200)
    const manifest = (await manifestRes.json()) as {
      queueId: string
      deviceSerial: string
      items: Array<{ index: number; objectKey: string; fileName: string; kind: string; downloadPath: string }>
    }
    expect(manifest.queueId).toBe(queueId)
    expect(manifest.deviceSerial).toBe(serialA)
    expect(manifest.items).toEqual([
      {
        index: 0,
        objectKey: photoKey,
        fileName: '01_item.jpg',
        kind: 'photo',
        downloadPath: `/api/internal-mobile-upload/media?queueId=${encodeURIComponent(queueId)}&index=0`,
      },
      {
        index: 1,
        objectKey: videoKey,
        fileName: '02_item.mp4',
        kind: 'video',
        downloadPath: `/api/internal-mobile-upload/media?queueId=${encodeURIComponent(queueId)}&index=1`,
      },
    ])

    // Bridge A streams item 1 (video)
    const streamRes = await handleMobileUploadMediaRequest(
      new Request(`https://app.example.test${manifest.items[1].downloadPath}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
      { db, readStream, storageConfigured: () => true },
    )
    expect(streamRes.status).toBe(200)
    expect(streamRes.headers.get('content-type')).toBe('video/mp4')
    expect(streamRes.headers.get('x-media-file-name')).toBe('02_item.mp4')
    expect(new Uint8Array(await streamRes.arrayBuffer())).toEqual(videoBytes)
  })
})

describe('Windows Connector mobile media staging and ADB push pipeline', () => {
  it('streams carousel media from bridge API to temp folder, pushes to /sdcard/DCIM/LivouUpload/<jobId>, scans MediaStore, and cleans up', async () => {
    const db = await createTestDb()
    const { tokenA, queueId, photoKey, videoKey, serialA } = await seedBridgeAndScheduledCarousel(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-stage-'))
    tempDirs.push(stagingRoot)

    const photoBytes = Buffer.from('fake-jpeg-payload-01')
    const videoBytes = Buffer.from('fake-mp4-reel-payload-02-longer')
    const readStream = async (key: string): Promise<MediaStreamObject | null> => {
      if (key === photoKey) return bytesStream(photoBytes, 'image/jpeg')
      if (key === videoKey) return bytesStream(videoBytes, 'video/mp4')
      return null
    }

    const adbCalls: string[][] = []
    const remoteSizes = new Map<string, number>()
    const runAdb: AdbCommandRunner = vi.fn(async (args) => {
      const list = [...args]
      adbCalls.push(list)
      if (list[2] === 'get-state') return { stdout: 'device\n', stderr: '' }
      if (list[2] === 'push') {
        const localFile = list[3]
        const remoteFile = list[4]
        const data = await readFile(localFile)
        remoteSizes.set(remoteFile, data.byteLength)
        return { stdout: '1 file pushed\n', stderr: '' }
      }
      if (list[2] === 'shell' && list[3] === 'stat') {
        const remoteFile = list[6]
        return { stdout: `${remoteSizes.get(remoteFile) ?? 0}\n`, stderr: '' }
      }
      return { stdout: '', stderr: '' }
    })

    const fakeFetch: typeof fetch = (input, init) =>
      handleMobileUploadMediaRequest(new Request(String(input), init), {
        db,
        readStream,
        storageConfigured: () => true,
      })

    const stager = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      runAdb,
      fetch: fakeFetch,
    })

    const staged = await stager.stageJobMediaToDevice({
      jobId: 'job_2099_carousel',
      queueId,
      expectedSerial: serialA,
      username: '@sliceoflivou',
    })

    expect(staged.remoteDir).toBe('/sdcard/DCIM/LivouUpload/job_2099_carousel')
    expect(staged.items).toHaveLength(2)
    expect(staged.items[0]).toMatchObject({
      index: 0,
      fileName: '01_item.jpg',
      kind: 'photo',
      remotePath: '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg',
      bytes: photoBytes.byteLength,
      sha256: sha256(photoBytes),
    })
    expect(staged.items[1]).toMatchObject({
      index: 1,
      fileName: '02_item.mp4',
      kind: 'video',
      remotePath: '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4',
      bytes: videoBytes.byteLength,
      sha256: sha256(videoBytes),
    })

    // Verify exact ADB command sequence for staging + MediaStore indexing
    expect(adbCalls).toEqual([
      ['-s', serialA, 'get-state'],
      ['-s', serialA, 'shell', 'rm', '-rf', '/sdcard/DCIM/LivouUpload/job_2099_carousel'],
      ['-s', serialA, 'shell', 'mkdir', '-p', '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou'],
      // Galleries show the newest file first, so the first slide goes last.
      ['-s', serialA, 'push', path.join(stagingRoot, 'job_2099_carousel', '02_item.mp4'), '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4'],
      ['-s', serialA, 'shell', 'touch', '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4'],
      ['-s', serialA, 'shell', 'stat', '-c', '%s', '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4'],
      ['-s', serialA, 'shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file:///sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4'],
      ['-s', serialA, 'shell', 'content', 'call', '--uri', 'content://media', '--method', 'scan_file', '--arg', '/storage/emulated/0/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4'],
      [
        '-s',
        serialA,
        'shell',
        'content',
        'update',
        '--uri',
        'content://media/external/file',
        '--where',
        "_data='/storage/emulated/0/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/02_item.mp4'",
        '--bind',
        expect.stringMatching(/^date_added:l:\d+$/),
        '--bind',
        expect.stringMatching(/^date_modified:l:\d+$/),
        '--bind',
        expect.stringMatching(/^datetaken:l:\d+$/),
      ],
      ['-s', serialA, 'push', path.join(stagingRoot, 'job_2099_carousel', '01_item.jpg'), '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg'],
      ['-s', serialA, 'shell', 'touch', '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg'],
      ['-s', serialA, 'shell', 'stat', '-c', '%s', '/sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg'],
      ['-s', serialA, 'shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file:///sdcard/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg'],
      ['-s', serialA, 'shell', 'content', 'call', '--uri', 'content://media', '--method', 'scan_file', '--arg', '/storage/emulated/0/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg'],
      [
        '-s',
        serialA,
        'shell',
        'content',
        'update',
        '--uri',
        'content://media/external/file',
        '--where',
        "_data='/storage/emulated/0/DCIM/LivouUpload/job_2099_carousel/sliceoflivou/01_item.jpg'",
        '--bind',
        expect.stringMatching(/^date_added:l:\d+$/),
        '--bind',
        expect.stringMatching(/^date_modified:l:\d+$/),
        '--bind',
        expect.stringMatching(/^datetaken:l:\d+$/),
      ],
    ])

    // Post-upload cleanup deletes local temp dir, remote dir, and MediaStore rows
    adbCalls.length = 0
    await staged.cleanup()
    await expect(access(staged.localDir)).rejects.toThrow()
    expect(adbCalls).toEqual([
      ['-s', serialA, 'shell', 'rm', '-rf', '/sdcard/DCIM/LivouUpload/job_2099_carousel'],
      [
        '-s',
        serialA,
        'shell',
        'content',
        'delete',
        '--uri',
        'content://media/external/file',
        '--where',
        "_data LIKE '/storage/emulated/0/DCIM/LivouUpload/job_2099_carousel/%' OR _data LIKE '/sdcard/DCIM/LivouUpload/job_2099_carousel/%'",
      ],
    ])
  })

  it('survives a short internet hiccup and downloads a file only once for several apps', async () => {
    const db = await createTestDb()
    const { tokenA, queueId, photoKey, videoKey, serialA } = await seedBridgeAndScheduledCarousel(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-hiccup-'))
    const cacheRoot = await mkdtemp(path.join(tmpdir(), 'livou-cache-'))
    tempDirs.push(stagingRoot, cacheRoot)
    const files: Record<string, Buffer> = { [photoKey]: Buffer.from('photo-bytes'), [videoKey]: Buffer.from('video-bytes-longer') }
    const reads: string[] = []
    const requests: string[] = []
    let hiccups: (Error | number)[] = [new TypeError('fetch failed'), 502]
    const pushed = new Map<string, Buffer>()
    const stager = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      cacheRoot,
      retryDelaysMs: [1, 1, 1],
      runAdb: async (args) => {
        if (args[2] === 'get-state') return { stdout: 'device', stderr: '' }
        if (args[2] === 'push') pushed.set(args[4], await readFile(args[3]))
        return { stdout: args[3] === 'stat' ? String(pushed.get(args[6])?.byteLength) : '', stderr: '' }
      },
      fetch: async (input, init) => {
        requests.push(String(input))
        const hiccup = hiccups.shift()
        if (hiccup instanceof Error) throw hiccup
        if (hiccup) return new Response('sebentar', { status: hiccup })
        return handleMobileUploadMediaRequest(new Request(String(input), init), {
          db,
          storageConfigured: () => true,
          readStream: async (key) => {
            reads.push(key)
            return bytesStream(files[key], key === photoKey ? 'image/jpeg' : 'video/mp4')
          },
        })
      },
    })
    const stage = (jobId: string) => stager.stageJobMediaToDevice({ jobId, queueId, expectedSerial: serialA })

    const first = await stage('job_tiktok')
    await first.cleanup()
    const second = await stage('job_shopee')
    expect(reads).toEqual([photoKey, videoKey])
    expect(second.items.map((item) => pushed.get(item.remotePath)?.toString())).toEqual(['photo-bytes', 'video-bytes-longer'])

    // A file damaged on disk is noticed and fetched again.
    for (const name of await readdir(cacheRoot)) await writeFile(path.join(cacheRoot, name), 'rusak')
    const third = await stage('job_instagram')
    expect(reads).toHaveLength(4)
    expect(third.items.map((item) => pushed.get(item.remotePath)?.toString())).toEqual(['photo-bytes', 'video-bytes-longer'])

    // A refusal is an answer, not a hiccup.
    requests.length = 0
    hiccups = [403]
    await expect(stage('job_ditolak')).rejects.toThrow('HTTP 403')
    expect(requests).toHaveLength(1)
  })

  it('rolls back both local temp and remote /sdcard folder when download is truncated or remote stat mismatches', async () => {
    const db = await createTestDb()
    const { tokenA, queueId, photoKey, videoKey, serialA } = await seedBridgeAndScheduledCarousel(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-rollback-'))
    tempDirs.push(stagingRoot)

    // Case 1: Truncated download (Content-Length claims 100 bytes, stream only sends 4)
    const truncatedFetch: typeof fetch = (input, init) =>
      handleMobileUploadMediaRequest(new Request(String(input), init), {
        db,
        readStream: async (key) =>
          key === photoKey ? bytesStream(new Uint8Array([1, 2, 3, 4]), 'image/jpeg', 100) : null,
        storageConfigured: () => true,
      })

    const adbSpy = vi.fn<AdbCommandRunner>(async () => ({ stdout: 'device\n', stderr: '' }))
    const stagerTruncated = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      runAdb: adbSpy,
      fetch: truncatedFetch,
      retryDelaysMs: [],
    })

    await expect(
      stagerTruncated.stageJobMediaToDevice({ jobId: 'job_trunc', queueId, expectedSerial: serialA }),
    ).rejects.toThrow(/Incomplete media download/i)
    await expect(access(path.join(stagingRoot, 'job_trunc'))).rejects.toThrow()
    expect(adbSpy).not.toHaveBeenCalled()

    // Case 2: Remote stat mismatch after adb push -> cleans up both local dir AND remote /sdcard dir
    const fullFetch: typeof fetch = (input, init) =>
      handleMobileUploadMediaRequest(new Request(String(input), init), {
        db,
        readStream: async (key) => {
          if (key === photoKey) return bytesStream(Buffer.from('photo-ok'), 'image/jpeg')
          if (key === videoKey) return bytesStream(Buffer.from('video-ok'), 'video/mp4')
          return null
        },
        storageConfigured: () => true,
      })
    const calls: string[][] = []
    const corruptedAdb: AdbCommandRunner = async (args) => {
      const list = [...args]
      calls.push(list)
      if (list[2] === 'get-state') return { stdout: 'device\n', stderr: '' }
      if (list[2] === 'shell' && list[3] === 'stat') return { stdout: '2\n', stderr: '' }
      return { stdout: '', stderr: '' }
    }
    const stagerCorrupt = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      runAdb: corruptedAdb,
      fetch: fullFetch,
    })

    await expect(
      stagerCorrupt.stageJobMediaToDevice({ jobId: 'job_corrupt', queueId, expectedSerial: serialA }),
    ).rejects.toThrow(/Remote file size mismatch/i)
    await expect(access(path.join(stagingRoot, 'job_corrupt'))).rejects.toThrow()
    expect(calls[calls.length - 1]).toEqual(['-s', serialA, 'shell', 'rm', '-rf', '/sdcard/DCIM/LivouUpload/job_corrupt'])
  })

  it('rejects unsafe jobId or mismatched serial before touching disk or ADB, and sweeps only stale local dirs', async () => {
    const db = await createTestDb()
    const { tokenA, queueId } = await seedBridgeAndScheduledCarousel(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-guard-'))
    tempDirs.push(stagingRoot)

    const adbSpy = vi.fn<AdbCommandRunner>(async () => ({ stdout: 'device\n', stderr: '' }))
    const fakeFetch: typeof fetch = (input, init) =>
      handleMobileUploadMediaRequest(new Request(String(input), init), {
        db,
        storageConfigured: () => true,
      })
    const stager = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      runAdb: adbSpy,
      fetch: fakeFetch,
    })

    await expect(
      stager.stageJobMediaToDevice({ jobId: '../escape', queueId, expectedSerial: 'ANDROID-SERIAL-A' }),
    ).rejects.toThrow(/Invalid mobile upload job id/i)
    await expect(
      stager.stageJobMediaToDevice({ jobId: 'job id; rm', queueId, expectedSerial: 'ANDROID-SERIAL-A' }),
    ).rejects.toThrow(/Invalid mobile upload job id/i)
    await expect(
      stager.stageJobMediaToDevice({ jobId: 'job_wrong_phone', queueId, expectedSerial: 'OTHER-SERIAL' }),
    ).rejects.toThrow(/device serial mismatch/i)
    expect(adbSpy).not.toHaveBeenCalled()

    // Sweep removes only expired staging folders
    const oldDir = path.join(stagingRoot, 'job_old')
    const freshDir = path.join(stagingRoot, 'job_fresh')
    await mkdir(oldDir, { mode: 0o700 })
    await mkdir(freshDir, { mode: 0o700 })
    const now = Date.now()
    const oldTime = new Date(now - 8 * 60 * 60 * 1000)
    await utimes(oldDir, oldTime, oldTime)

    const removed = await sweepStaleLocalStaging(stagingRoot, 6 * 60 * 60 * 1000, now)
    expect(removed).toBe(1)
    await expect(access(oldDir)).rejects.toThrow()
    await expect(access(freshDir)).resolves.toBeUndefined()
  })

  it('tolerates legacy am broadcast MEDIA_SCANNER_SCAN_FILE failure when Android 11 content call scan_file succeeds, and fails if both fail', async () => {
    const db = await createTestDb()
    const { tokenA, queueId, photoKey, videoKey, serialA } = await seedBridgeAndScheduledCarousel(db)
    const stagingRoot = await mkdtemp(path.join(tmpdir(), 'livou-scan-'))
    tempDirs.push(stagingRoot)

    const photoBytes = Buffer.from('scan-photo-01')
    const videoBytes = Buffer.from('scan-video-02')
    const readStream = async (key: string): Promise<MediaStreamObject | null> => {
      if (key === photoKey) return bytesStream(photoBytes, 'image/jpeg')
      if (key === videoKey) return bytesStream(videoBytes, 'video/mp4')
      return null
    }
    const fakeFetch: typeof fetch = (input, init) =>
      handleMobileUploadMediaRequest(new Request(String(input), init), {
        db,
        readStream,
        storageConfigured: () => true,
      })

    const remoteSizes = new Map<string, number>()
    const legacyFailOnlyAdb: AdbCommandRunner = async (args) => {
      const list = [...args]
      if (list[2] === 'get-state') return { stdout: 'device\n', stderr: '' }
      if (list[2] === 'push') {
        const data = await readFile(list[3])
        remoteSizes.set(list[4], data.byteLength)
        return { stdout: '1 file pushed\n', stderr: '' }
      }
      if (list[2] === 'shell' && list[3] === 'stat') {
        return { stdout: `${remoteSizes.get(list[6]) ?? 0}\n`, stderr: '' }
      }
      if (list[2] === 'shell' && list[3] === 'am' && list[4] === 'broadcast') {
        throw new Error('am broadcast killed by OS')
      }
      return { stdout: '', stderr: '' }
    }

    const resilientStager = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      runAdb: legacyFailOnlyAdb,
      fetch: fakeFetch,
    })

    const staged = await resilientStager.stageJobMediaToDevice({
      jobId: 'job_scan_fallback',
      queueId,
      expectedSerial: serialA,
    })
    expect(staged.items).toHaveLength(2)
    await staged.cleanup()

    const bothFailAdb: AdbCommandRunner = async (args) => {
      const list = [...args]
      if (list[2] === 'get-state') return { stdout: 'device\n', stderr: '' }
      if (list[2] === 'push') {
        const data = await readFile(list[3])
        remoteSizes.set(list[4], data.byteLength)
        return { stdout: '1 file pushed\n', stderr: '' }
      }
      if (list[2] === 'shell' && list[3] === 'stat') {
        return { stdout: `${remoteSizes.get(list[6]) ?? 0}\n`, stderr: '' }
      }
      if (list[2] === 'shell' && list[3] === 'am' && list[4] === 'broadcast') {
        throw new Error('legacy broadcast failed')
      }
      if (list[2] === 'shell' && list[3] === 'content' && list[4] === 'call') {
        throw new Error('modern scan_file failed')
      }
      return { stdout: '', stderr: '' }
    }

    const strictStager = createMobileMediaStager({
      origin: 'https://affiliate.livougroup.com',
      credential: tokenA,
      stagingRoot,
      runAdb: bothFailAdb,
      fetch: fakeFetch,
    })
    await expect(
      strictStager.stageJobMediaToDevice({
        jobId: 'job_scan_both_fail',
        queueId,
        expectedSerial: serialA,
      }),
    ).rejects.toThrow(/modern scan_file failed/i)
  })
})
