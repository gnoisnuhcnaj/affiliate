import type { z } from 'zod'
import {
  MOBILE_UPLOAD_RENEW_INTERVAL_MS,
  checkpointJobResponseSchema,
  completeJobResponseSchema,
  pollDueJobsResponseSchema,
  type ClaimedMobileUploadJob,
  type DeviceTelemetryItem,
  type MobileCommentOutcome,
} from '../protocol/mobile-upload-jobs'
import type { StagedJobMedia } from './mobile-media-transfer'
import type {
  CapturedFailureScreenshot,
  FailureScreenshotMime,
  MobilePlatformUploadDriver,
} from './mobile-platform-uploader'

const BRIDGE_CREDENTIAL_PATTERN = /^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/
const RESPONSE_LIMIT_BYTES = 256 * 1024

export interface SchedulerDevice {
  id: string
  name: string
  state: 'online' | 'offline'
}

export interface MobileUploadJobsClient {
  pollDueJobs(
    onlineSerials: readonly string[],
    signal?: AbortSignal,
    deviceTelemetry?: readonly DeviceTelemetryItem[],
  ): Promise<ClaimedMobileUploadJob[]>
  checkpointJob(
    input: {
      stageId: string
      deviceSerial: string
      fence: number
      claimToken: string
      phase: 'publishing' | 'renew'
    },
    signal?: AbortSignal,
  ): Promise<{ ok: true; leaseExpiresAt: string }>
  completeJob(
    input: {
      stageId: string
      deviceSerial: string
      fence: number
      claimToken: string
      outcome: 'published' | 'failed' | 'uncertain'
      publishedUrl?: string
      publishedAt?: string
      failureCode?: string
      failureMessage?: string
      failureScreenshotBase64?: string
      failureScreenshotMimeType?: FailureScreenshotMime
      commentOutcome?: MobileCommentOutcome
    },
    signal?: AbortSignal,
  ): Promise<{
    ok: true
    status: 'completed' | 'failed' | 'unknown'
    unggahanId?: string | null
    failureScreenshotKey?: string | null
  }>
}

export interface MobileMediaStagerLike {
  stageJobMediaToDevice(input: {
    jobId: string
    queueId: string
    expectedSerial: string
    signal?: AbortSignal
  }): Promise<StagedJobMedia>
  cleanupJobMedia(input: {
    jobId: string
    expectedSerial: string
    signal?: AbortSignal
  }): Promise<void>
}

function validateOrigin(value: string): string {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.origin !== value ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Canonical HTTPS origin required')
  }
  return url.origin
}

async function readBoundedJson(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body) {
    throw new Error('Empty response body from mobile upload scheduler')
  }
  const reader = response.body.getReader()
  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', onAbort, { once: true })
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.byteLength
      if (bytes > RESPONSE_LIMIT_BYTES) {
        throw new Error('Mobile upload scheduler response too large')
      }
      chunks.push(part.value)
    }
    signal.throwIfAborted()
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } finally {
    signal.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/** Bridge-authenticated HTTP client for `POST /api/internal-mobile-upload/jobs`. */
export function createMobileUploadJobsClient(options: {
  origin: string
  credential: string
  fetch?: typeof fetch
}): MobileUploadJobsClient {
  const origin = validateOrigin(options.origin)
  if (!BRIDGE_CREDENTIAL_PATTERN.test(options.credential)) {
    throw new Error('Invalid bridge credential')
  }
  const send = options.fetch ?? fetch
  const endpoint = `${origin}/api/internal-mobile-upload/jobs`

  async function postJson<T>(
    body: Record<string, unknown>,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    signal?.throwIfAborted()
    const deadline = AbortSignal.any([
      AbortSignal.timeout(20_000),
      ...(signal ? [signal] : []),
    ])
    const response = await send(endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: deadline,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.credential}`,
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw new Error(`Mobile upload job request rejected (HTTP ${response.status})`)
    }
    const raw = await readBoundedJson(response, deadline)
    return schema.parse(raw)
  }

  return {
    async pollDueJobs(onlineSerials, signal, deviceTelemetry) {
      const unique = [...new Set(onlineSerials)]
      if (unique.length === 0) return []
      const payload: Record<string, unknown> = {
        action: 'poll_due_jobs',
        onlineSerials: unique,
      }
      if (deviceTelemetry && deviceTelemetry.length > 0) {
        payload.deviceTelemetry = [...deviceTelemetry]
      }
      const parsed = await postJson(payload, pollDueJobsResponseSchema, signal)
      return parsed.jobs
    },
    async checkpointJob(input, signal) {
      return postJson({ action: 'checkpoint_job', ...input }, checkpointJobResponseSchema, signal)
    },
    async completeJob(input, signal) {
      return postJson({ action: 'complete_job', ...input }, completeJobResponseSchema, signal)
    },
  }
}

function sanitizeFailureMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : ''
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return fallback
  return clean.length > 280 ? `${clean.slice(0, 277)}...` : clean
}

export interface MultiDeviceUploadScheduler {
  runTick(signal?: AbortSignal): Promise<{
    onlineCount: number
    activeCount: number
    claimedCount: number
  }>
  activeSerials(): string[]
  waitForIdle(): Promise<void>
  stop(): void
}

/**
 * Coordinates parallel execution across multiple Android phones attached to one Windows PC
 * while enforcing strict single-job serialization per individual phone serial.
 */
export function createMultiDeviceUploadScheduler(options: {
  jobsClient: MobileUploadJobsClient
  mediaStager: MobileMediaStagerLike
  listDevices: (signal?: AbortSignal) => Promise<readonly SchedulerDevice[]>
  uploadDriver: MobilePlatformUploadDriver
  heartbeatDevices?: (devices: readonly SchedulerDevice[], signal?: AbortSignal) => Promise<void>
  collectDeviceTelemetry?: (
    serials: readonly string[],
    signal?: AbortSignal,
  ) => Promise<readonly DeviceTelemetryItem[]>
  prepareDevice?: (
    job: ClaimedMobileUploadJob,
    signal?: AbortSignal,
  ) => Promise<{ ok: true } | { ok: false; failureCode: string; failureMessage: string }>
  captureFallbackScreenshot?: (serial: string) => Promise<CapturedFailureScreenshot | undefined>
  renewIntervalMs?: number
  onStatusChange?: (status: string) => void
}): MultiDeviceUploadScheduler {
  const renewIntervalMs = options.renewIntervalMs ?? MOBILE_UPLOAD_RENEW_INTERVAL_MS
  const inFlightBySerial = new Map<string, Promise<void>>()
  let lastOnlineCount = 0
  let stopped = false

  function emitStatus() {
    if (!options.onStatusChange) return
    const active = inFlightBySerial.size
    if (active > 0) {
      options.onStatusChange(
        `Auto upload aktif · ${active} HP mengunggah (${lastOnlineCount} HP online)`,
      )
    } else if (lastOnlineCount > 0) {
      options.onStatusChange(
        `Auto upload aktif · menunggu jadwal (${lastOnlineCount} HP online)`,
      )
    } else {
      options.onStatusChange('Auto upload aktif · belum ada HP online')
    }
  }

  async function executeClaimedJob(job: ClaimedMobileUploadJob, signal?: AbortSignal): Promise<void> {
    let staged: StagedJobMedia | null = null
    let checkpointedPublishing = false
    let renewInFlight = false
    let renewTimer: ReturnType<typeof setInterval> | null = null

    if (renewIntervalMs > 0) {
      renewTimer = setInterval(() => {
        if (renewInFlight || stopped || signal?.aborted) return
        renewInFlight = true
        void options.jobsClient
          .checkpointJob(
            {
              stageId: job.stageId,
              deviceSerial: job.deviceSerial,
              fence: job.fence,
              claimToken: job.claimToken,
              phase: 'renew',
            },
            signal,
          )
          .catch(() => {})
          .finally(() => {
            renewInFlight = false
          })
      }, renewIntervalMs)
    }

    try {
      if (options.prepareDevice) {
        const prep = await options.prepareDevice(job, signal)
        if (!prep.ok) {
          const shot = await options.captureFallbackScreenshot?.(job.deviceSerial).catch(() => undefined)
          await options.jobsClient.completeJob({
            stageId: job.stageId,
            deviceSerial: job.deviceSerial,
            fence: job.fence,
            claimToken: job.claimToken,
            outcome: 'failed',
            failureCode: prep.failureCode,
            failureMessage: prep.failureMessage,
            ...(shot
              ? {
                  failureScreenshotBase64: shot.base64,
                  failureScreenshotMimeType: shot.mimeType,
                }
              : {}),
          })
          return
        }
      }

      if (job.jobKind === 'tiktok_cart' || job.jobKind === 'mobile_comment') {
        staged = {
          jobId: job.stageId,
          queueId: job.queueId,
          deviceSerial: job.deviceSerial,
          localDir: '',
          remoteDir: '',
          items: [],
          cleanup: async () => {},
        }
      } else {
        try {
          staged = await options.mediaStager.stageJobMediaToDevice({
            jobId: job.stageId,
            queueId: job.queueId,
            expectedSerial: job.deviceSerial,
            signal,
          })
        } catch (error) {
          await options.jobsClient.completeJob({
            stageId: job.stageId,
            deviceSerial: job.deviceSerial,
            fence: job.fence,
            claimToken: job.claimToken,
            outcome: 'failed',
            failureCode: 'media_stage_failed',
            failureMessage: sanitizeFailureMessage(
              error,
              'Gagal mengunduh atau menyalin media ke galeri HP',
            ),
          })
          return
        }
      }

      await options.jobsClient.checkpointJob(
        {
          stageId: job.stageId,
          deviceSerial: job.deviceSerial,
          fence: job.fence,
          claimToken: job.claimToken,
          phase: 'publishing',
        },
        signal,
      )
      checkpointedPublishing = true

      const result = await options.uploadDriver(job, staged, signal)
      if (result.outcome === 'published') {
        const commentOutcome: MobileCommentOutcome | undefined = result.commentOutcome
          ? {
              status: result.commentOutcome.status,
              ...(result.commentOutcome.commentUrl
                ? { commentUrl: result.commentOutcome.commentUrl }
                : {}),
              ...(result.commentOutcome.commentedAt
                ? { commentedAt: result.commentOutcome.commentedAt }
                : {}),
              ...(result.commentOutcome.failureCode
                ? { failureCode: result.commentOutcome.failureCode }
                : {}),
              ...(result.commentOutcome.failureMessage
                ? { failureMessage: result.commentOutcome.failureMessage }
                : {}),
              ...(result.commentOutcome.failureScreenshot
                ? {
                    failureScreenshotBase64: result.commentOutcome.failureScreenshot.base64,
                    failureScreenshotMimeType: result.commentOutcome.failureScreenshot.mimeType,
                  }
                : {}),
            }
          : undefined
        await options.jobsClient.completeJob({
          stageId: job.stageId,
          deviceSerial: job.deviceSerial,
          fence: job.fence,
          claimToken: job.claimToken,
          outcome: 'published',
          publishedUrl: result.publishedUrl,
          publishedAt: result.publishedAt,
          ...(commentOutcome ? { commentOutcome } : {}),
        })
      } else {
        const shot =
          result.failureScreenshot ??
          (await options.captureFallbackScreenshot?.(job.deviceSerial).catch(() => undefined))
        await options.jobsClient.completeJob({
          stageId: job.stageId,
          deviceSerial: job.deviceSerial,
          fence: job.fence,
          claimToken: job.claimToken,
          outcome: result.outcome,
          failureCode: result.failureCode,
          failureMessage: result.failureMessage,
          ...(shot
            ? {
                failureScreenshotBase64: shot.base64,
                failureScreenshotMimeType: shot.mimeType,
              }
            : {}),
        })
      }
    } catch (error) {
      const shot = await options.captureFallbackScreenshot?.(job.deviceSerial).catch(() => undefined)
      await options.jobsClient
        .completeJob({
          stageId: job.stageId,
          deviceSerial: job.deviceSerial,
          fence: job.fence,
          claimToken: job.claimToken,
          outcome: checkpointedPublishing ? 'uncertain' : 'failed',
          failureCode: checkpointedPublishing
            ? 'execution_interrupted_uncertain'
            : 'pre_publish_error',
          failureMessage: sanitizeFailureMessage(
            error,
            checkpointedPublishing
              ? 'Eksekusi terhenti di tengah proses unggah — periksa aplikasi di HP'
              : 'Gagal mempersiapkan eksekusi unggah di HP',
          ),
          ...(shot
            ? {
                failureScreenshotBase64: shot.base64,
                failureScreenshotMimeType: shot.mimeType,
              }
            : {}),
        })
        .catch(() => {})
    } finally {
      if (renewTimer !== null) clearInterval(renewTimer)
      if (staged) {
        await staged.cleanup().catch(() => {})
      }
      inFlightBySerial.delete(job.deviceSerial)
      emitStatus()
    }
  }

  return {
    async runTick(signal) {
      if (stopped || signal?.aborted) {
        return { onlineCount: lastOnlineCount, activeCount: inFlightBySerial.size, claimedCount: 0 }
      }
      const devices = await options.listDevices(signal)
      if (options.heartbeatDevices) {
        await options.heartbeatDevices(devices, signal).catch(() => {})
      }

      const onlineSerials = [
        ...new Set(devices.filter((device) => device.state === 'online').map((device) => device.id)),
      ]
      lastOnlineCount = onlineSerials.length
      const idleSerials = onlineSerials.filter((serial) => !inFlightBySerial.has(serial))

      if (idleSerials.length === 0) {
        emitStatus()
        return {
          onlineCount: onlineSerials.length,
          activeCount: inFlightBySerial.size,
          claimedCount: 0,
        }
      }

      const deviceTelemetry = options.collectDeviceTelemetry
        ? await options.collectDeviceTelemetry(idleSerials, signal).catch(() => [])
        : undefined
      const claimedJobs = await options.jobsClient.pollDueJobs(idleSerials, signal, deviceTelemetry)
      let startedCount = 0
      for (const job of claimedJobs) {
        if (inFlightBySerial.has(job.deviceSerial)) continue
        startedCount += 1
        const worker = executeClaimedJob(job, signal)
        inFlightBySerial.set(job.deviceSerial, worker)
      }

      emitStatus()
      return {
        onlineCount: onlineSerials.length,
        activeCount: inFlightBySerial.size,
        claimedCount: startedCount,
      }
    },
    activeSerials() {
      return [...inFlightBySerial.keys()]
    },
    async waitForIdle() {
      while (inFlightBySerial.size > 0) {
        await Promise.allSettled([...inFlightBySerial.values()])
      }
    },
    stop() {
      stopped = true
    },
  }
}
