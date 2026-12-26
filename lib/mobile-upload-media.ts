import 'server-only'
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { getDbOrThrow, type DbConnection } from '@/db'
import {
  accounts,
  autoScheduleQueue,
  autoScheduleStages,
  contents,
  mobileFlowRuns,
  workspaceBridges,
  workspaceDevices,
} from '@/db/schema'
import {
  MAX_MEDIA_ITEMS_PER_JOB,
  buildDeviceMediaFileName,
  type MobileUploadMediaItem,
  type MobileUploadMediaManifest,
} from '@/connector/protocol/mobile-upload-media'
import { safeMediaObjectKey } from '@/lib/media-object-key'
import { mediaKindFor } from '@/lib/photos'
import { contentMediaKeys } from '@/lib/publication-media'
import { getMediaStream, objectStorageConfigured, type MediaStreamObject } from '@/lib/r2'
import { resolveScopedBridgeCredential } from '@/lib/workspaces/bridge-auth'
import type { VerifiedBridgeScope } from '@/lib/workspaces/device-jobs'
import { WorkspaceAccessError, WorkspaceInputError, WorkspaceNotFoundError } from '@/lib/workspaces/errors'

const BRIDGE_BEARER_PATTERN = /^Bearer (wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43})$/
const QUEUE_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/
const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' } as const

/** Authenticate a paired Windows Connector machine credential (`wbridge_<bridgeId>_<secret>`). */
export async function authenticateMobileUploadBridge(
  db: DbConnection,
  authorizationHeader: string | null,
): Promise<VerifiedBridgeScope> {
  const token = BRIDGE_BEARER_PATTERN.exec(authorizationHeader ?? '')?.[1]
  if (!token) {
    throw new WorkspaceAccessError('Credential bridge diperlukan')
  }
  const scope = await resolveScopedBridgeCredential(db, token)
  if (!scope) {
    throw new WorkspaceAccessError('Credential bridge tidak berlaku')
  }
  return scope
}

/**
 * Resolve the ordered media manifest for an active Mobile MCP stage pinned to a
 * device belonging to the authenticated bridge and workspace.
 */
export async function resolveBridgeStageMediaManifest(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  queueId: string,
): Promise<MobileUploadMediaManifest> {
  if (!QUEUE_ID_PATTERN.test(queueId)) {
    throw new WorkspaceInputError('queueId tidak valid')
  }

  const [record] = await db
    .select({
      stageId: autoScheduleStages.id,
      submissionSnapshot: autoScheduleStages.submissionSnapshot,
      contentId: autoScheduleQueue.contentId,
      deviceId: workspaceDevices.id,
      deviceSerial: workspaceDevices.serial,
    })
    .from(autoScheduleStages)
    .innerJoin(autoScheduleQueue, eq(autoScheduleQueue.id, autoScheduleStages.queueId))
    .innerJoin(accounts, eq(accounts.id, autoScheduleQueue.accountId))
    .innerJoin(contents, eq(contents.id, autoScheduleQueue.contentId))
    .innerJoin(
      workspaceDevices,
      and(
        eq(workspaceDevices.id, autoScheduleStages.providerAccountId),
        eq(workspaceDevices.workspaceId, scope.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
      ),
    )
    .innerJoin(
      workspaceBridges,
      and(
        eq(workspaceBridges.id, scope.bridgeId),
        eq(workspaceBridges.workspaceId, scope.workspaceId),
        eq(workspaceBridges.generation, scope.generation),
        isNull(workspaceBridges.revokedAt),
      ),
    )
    .where(
      and(
        eq(autoScheduleStages.queueId, queueId),
        eq(autoScheduleStages.kind, 'main'),
        eq(autoScheduleStages.providerId, 'mobile-mcp'),
        inArray(autoScheduleStages.status, ['submitting', 'progress', 'unknown']),
        or(eq(accounts.workspaceId, scope.workspaceId), isNull(accounts.workspaceId)),
        or(eq(contents.workspaceId, scope.workspaceId), isNull(contents.workspaceId)),
      ),
    )
    .limit(1)

  if (!record) return resolveFlowMediaManifest(db, scope, queueId)

  const snapshotKeys = record.submissionSnapshot?.mediaKeys
  const rawKeys =
    Array.isArray(snapshotKeys) && snapshotKeys.length > 0
      ? snapshotKeys
      : await contentMediaKeys(db, record.contentId)

  return {
    queueId,
    stageId: record.stageId,
    deviceId: record.deviceId,
    deviceSerial: record.deviceSerial,
    items: buildMediaItems(queueId, rawKeys),
  }
}

/** Media of a calibration lesson or test (ADR-0098), only while the connector holds its claim. */
async function resolveFlowMediaManifest(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  runId: string,
): Promise<MobileUploadMediaManifest> {
  const [run] = await db
    .select({
      contentId: contents.id,
      deviceId: workspaceDevices.id,
      deviceSerial: workspaceDevices.serial,
    })
    .from(mobileFlowRuns)
    .innerJoin(contents, eq(contents.id, mobileFlowRuns.contentId))
    .innerJoin(
      workspaceDevices,
      and(
        eq(workspaceDevices.id, mobileFlowRuns.deviceId),
        eq(workspaceDevices.workspaceId, mobileFlowRuns.workspaceId),
        eq(workspaceDevices.bridgeId, scope.bridgeId),
      ),
    )
    .where(
      and(
        eq(mobileFlowRuns.id, runId),
        eq(mobileFlowRuns.workspaceId, scope.workspaceId),
        eq(mobileFlowRuns.status, 'running'),
        isNotNull(mobileFlowRuns.claimTokenHash),
        or(eq(contents.workspaceId, scope.workspaceId), isNull(contents.workspaceId)),
      ),
    )
    .limit(1)
  if (!run) throw new WorkspaceNotFoundError('Stage media mobile tidak ditemukan untuk bridge ini')
  return {
    queueId: runId,
    stageId: runId,
    deviceId: run.deviceId,
    deviceSerial: run.deviceSerial,
    items: buildMediaItems(runId, await contentMediaKeys(db, run.contentId)),
  }
}

function buildMediaItems(queueId: string, rawKeys: readonly string[]): MobileUploadMediaItem[] {
  if (
    rawKeys.length === 0 ||
    rawKeys.length > MAX_MEDIA_ITEMS_PER_JOB ||
    !rawKeys.every(safeMediaObjectKey)
  ) {
    throw new WorkspaceInputError('Daftar media Content tidak valid')
  }

  return rawKeys.map((objectKey, index) => {
    let fileName: string
    try {
      fileName = buildDeviceMediaFileName(index, objectKey)
    } catch {
      throw new WorkspaceInputError('Ekstensi media Content tidak didukung')
    }
    return {
      index,
      objectKey,
      fileName,
      kind: mediaKindFor(objectKey),
      downloadPath: `/api/internal-mobile-upload/media?queueId=${encodeURIComponent(queueId)}&index=${index}`,
    }
  })
}

/** Stream one verified media item belonging to an active Mobile MCP stage on this bridge. */
export async function streamBridgeStageMediaItem(
  db: DbConnection,
  scope: VerifiedBridgeScope,
  queueId: string,
  index: number,
  readStream: (key: string) => Promise<MediaStreamObject | null> = getMediaStream,
): Promise<{
  manifest: MobileUploadMediaManifest
  item: MobileUploadMediaItem
  stream: MediaStreamObject
}> {
  if (!Number.isSafeInteger(index) || index < 0 || index >= MAX_MEDIA_ITEMS_PER_JOB) {
    throw new WorkspaceInputError('Index media tidak valid')
  }
  const manifest = await resolveBridgeStageMediaManifest(db, scope, queueId)
  const item = manifest.items[index]
  if (!item) {
    throw new WorkspaceNotFoundError('Item media tidak ditemukan')
  }
  const stream = await readStream(item.objectKey)
  if (!stream) {
    throw new WorkspaceNotFoundError('Objek media tidak ditemukan di storage')
  }
  return { manifest, item, stream }
}

/** HTTP handler for `GET /api/internal-mobile-upload/media`. */
export async function handleMobileUploadMediaRequest(
  request: Request,
  deps?: {
    db?: DbConnection
    readStream?: (key: string) => Promise<MediaStreamObject | null>
    storageConfigured?: () => boolean
  },
): Promise<Response> {
  try {
    const db = deps?.db ?? (await getDbOrThrow())
    const scope = await authenticateMobileUploadBridge(db, request.headers.get('authorization'))
    const url = new URL(request.url)
    const queueId = url.searchParams.get('queueId')?.trim() ?? ''
    const indexParam = url.searchParams.get('index')

    if (indexParam === null) {
      const manifest = await resolveBridgeStageMediaManifest(db, scope, queueId)
      return NextResponse.json(manifest, { headers: PRIVATE_NO_STORE })
    }

    if (!/^\d+$/.test(indexParam)) {
      throw new WorkspaceInputError('Index media tidak valid')
    }
    const checkStorage = deps?.storageConfigured ?? objectStorageConfigured
    if (!checkStorage()) {
      return NextResponse.json(
        { error: 'Object storage belum dikonfigurasi di server' },
        { status: 503, headers: PRIVATE_NO_STORE },
      )
    }

    const index = Number(indexParam)
    const { item, stream } = await streamBridgeStageMediaItem(
      db,
      scope,
      queueId,
      index,
      deps?.readStream ?? getMediaStream,
    )
    const headers = new Headers({
      'Content-Type': stream.contentType,
      'Cache-Control': 'private, no-store',
      'X-Media-File-Name': item.fileName,
    })
    if (stream.contentLength !== undefined) {
      headers.set('Content-Length', String(stream.contentLength))
    }
    return new NextResponse(stream.body, { status: 200, headers })
  } catch (error) {
    if (error instanceof WorkspaceAccessError) {
      return NextResponse.json({ error: error.message }, { status: 401, headers: PRIVATE_NO_STORE })
    }
    if (error instanceof WorkspaceInputError) {
      return NextResponse.json({ error: error.message }, { status: 400, headers: PRIVATE_NO_STORE })
    }
    if (error instanceof WorkspaceNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404, headers: PRIVATE_NO_STORE })
    }
    console.error('GET /api/internal-mobile-upload/media failed:', error)
    return NextResponse.json(
      { error: 'Media upload mobile sementara tidak tersedia' },
      { status: 502, headers: PRIVATE_NO_STORE },
    )
  }
}
