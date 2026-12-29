import { setTimeout as wait } from 'node:timers/promises'
import type { z } from 'zod'
import type { MobileCalibrationConfig } from '../protocol/mobile-calibration'
import {
  flowAcknowledgedResponseSchema,
  getUploadFlowResponseSchema,
  isMobileFlowTarget,
  pollDueFlowRunsResponseSchema,
  type ActiveUploadFlow,
  type ClaimedFlowRun,
  type ClaimedUploadTest,
  type CompleteFlowPreparationInput,
  type CompleteFlowRunInput,
  type DueFlowWork,
  type FlowPreparation,
  type GetUploadFlowInput,
  type ReportFlowStepInput,
} from '../protocol/mobile-flow'
import {
  MOBILE_UPLOAD_RENEW_INTERVAL_MS,
  checkpointJobResponseSchema,
  completeAccountCheckResponseSchema,
  completeJobResponseSchema,
  completeMetricsSyncResponseSchema,
  pollDueAccountChecksResponseSchema,
  pollDueJobsResponseSchema,
  pollDueMetricsSyncResponseSchema,
  type ClaimedDeviceAccountCheck,
  type ClaimedMetricsSyncItem,
  type ClaimedMobileUploadJob,
  type CompleteMetricsSyncItem,
  type DevicePlatformCheckResult,
  type DeviceTelemetryItem,
  type MobileCommentOutcome,
} from '../protocol/mobile-upload-jobs'
import type { FlowHooks, MobileFlowOutcome, MobileFlowRunner } from './mobile-flow-engine'
import type { StagedJobMedia } from './mobile-media-transfer'
import type {
  CapturedFailureScreenshot,
  DeviceAccountChecker,
  FailureScreenshotMime,
  MobilePlatformMetricsReader,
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
      cartAttached?: boolean
      commentOutcome?: MobileCommentOutcome
    },
    signal?: AbortSignal,
  ): Promise<{
    ok: true
    status: 'completed' | 'failed' | 'unknown'
    unggahanId?: string | null
    failureScreenshotKey?: string | null
  }>
  pollDueMetricsSync?(
    idleSerials: readonly string[],
    signal?: AbortSignal,
  ): Promise<ClaimedMetricsSyncItem[]>
  completeMetricsSync?(
    input: {
      deviceSerial: string
      results: readonly CompleteMetricsSyncItem[]
    },
    signal?: AbortSignal,
  ): Promise<{ ok: true; updatedCount: number }>
  pollDueAccountChecks?(
    idleSerials: readonly string[],
    signal?: AbortSignal,
  ): Promise<ClaimedDeviceAccountCheck[]>
  completeAccountCheck?(
    input: {
      deviceSerial: string
      results: readonly DevicePlatformCheckResult[]
    },
    signal?: AbortSignal,
  ): Promise<{ ok: true; updatedPlatforms: number; autoLinkedCount: number }>
  pollDueFlowRuns?(idleSerials: readonly string[], signal?: AbortSignal): Promise<DueFlowWork>
  completeFlowPreparation?(input: CompleteFlowPreparationInput, signal?: AbortSignal): Promise<{ ok: true }>
  getUploadFlow?(input: GetUploadFlowInput, signal?: AbortSignal): Promise<ActiveUploadFlow | null>
  reportFlowStep?(input: ReportFlowStepInput, signal?: AbortSignal): Promise<{ ok: true }>
  completeFlowRun?(input: CompleteFlowRunInput, signal?: AbortSignal): Promise<{ ok: true }>
}

export interface MobileMediaStagerLike {
  stageJobMediaToDevice(input: {
    jobId: string
    queueId: string
    expectedSerial: string
    username?: string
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
  onCalibration?: (config: MobileCalibrationConfig) => void
  connectorBundleSha256?: string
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
      throw new MobileUploadHttpError(response.status)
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
      if (
        options.connectorBundleSha256 &&
        /^[0-9a-f]{64}$/.test(options.connectorBundleSha256)
      ) {
        payload.connectorBundleSha256 = options.connectorBundleSha256
      }
      const parsed = await postJson(payload, pollDueJobsResponseSchema, signal)
      if (parsed.calibration) options.onCalibration?.(parsed.calibration)
      return parsed.jobs
    },
    async checkpointJob(input, signal) {
      return postJson({ action: 'checkpoint_job', ...input }, checkpointJobResponseSchema, signal)
    },
    async completeJob(input, signal) {
      return postJson({ action: 'complete_job', ...input }, completeJobResponseSchema, signal)
    },
    async pollDueMetricsSync(idleSerials, signal) {
      const unique = [...new Set(idleSerials)]
      if (unique.length === 0) return []
      const parsed = await postJson(
        { action: 'poll_due_metrics_sync', idleSerials: unique },
        pollDueMetricsSyncResponseSchema,
        signal,
      )
      if (parsed.calibration) options.onCalibration?.(parsed.calibration)
      return parsed.items
    },
    async completeMetricsSync(input, signal) {
      return postJson(
        { action: 'complete_metrics_sync', ...input },
        completeMetricsSyncResponseSchema,
        signal,
      )
    },
    async pollDueAccountChecks(idleSerials, signal) {
      const unique = [...new Set(idleSerials)]
      if (unique.length === 0) return []
      const parsed = await postJson(
        { action: 'poll_due_account_checks', idleSerials: unique },
        pollDueAccountChecksResponseSchema,
        signal,
      )
      if (parsed.calibration) options.onCalibration?.(parsed.calibration)
      return parsed.checks
    },
    async completeAccountCheck(input, signal) {
      return postJson(
        { action: 'complete_account_check', ...input },
        completeAccountCheckResponseSchema,
        signal,
      )
    },
    async pollDueFlowRuns(idleSerials, signal) {
      const unique = [...new Set(idleSerials)]
      if (unique.length === 0) return { runs: [], preparations: [], cleanups: [] }
      return postJson(
        { action: 'poll_due_flow_runs', idleSerials: unique },
        pollDueFlowRunsResponseSchema,
        signal,
      )
    },
    async completeFlowPreparation(input, signal) {
      return postJson({ action: 'complete_flow_preparation', ...input }, flowAcknowledgedResponseSchema, signal)
    },
    async getUploadFlow(input, signal) {
      const parsed = await postJson({ action: 'get_upload_flow', ...input }, getUploadFlowResponseSchema, signal)
      return parsed.flow
    },
    async reportFlowStep(input, signal) {
      return postJson({ action: 'report_flow_step', ...input }, flowAcknowledgedResponseSchema, signal)
    },
    async completeFlowRun(input, signal) {
      return postJson({ action: 'complete_flow_run', ...input }, flowAcknowledgedResponseSchema, signal)
    },
  }
}

class MobileUploadHttpError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`Mobile upload job request rejected (HTTP ${status})`)
    this.name = 'MobileUploadHttpError'
    this.status = status
  }
}

function extractHttpStatus(error: unknown): number | null {
  if (error instanceof MobileUploadHttpError) return error.status
  if (error && typeof error === 'object' && 'status' in error) {
    const candidate = (error as { status?: unknown }).status
    if (typeof candidate === 'number' && Number.isInteger(candidate)) return candidate
  }
  if (error instanceof Error) {
    const match = /\bHTTP\s+(\d{3})\b/i.exec(error.message)
    if (match?.[1]) return Number(match[1])
  }
  return null
}

function isRetryableCompleteError(error: unknown): boolean {
  const status = extractHttpStatus(error)
  if (status !== null) {
    return status >= 500 || status === 408 || status === 429
  }
  return true
}

type CompleteJobPayload = Parameters<MobileUploadJobsClient['completeJob']>[0]

function sanitizeFailureMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : ''
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return fallback
  return clean.length > 280 ? `${clean.slice(0, 277)}...` : clean
}

/** Traces carry on-screen labels; an over-long message would be a 400 and lose the outcome. */
function clampFailureText(payload: CompleteJobPayload): CompleteJobPayload {
  const comment = payload.commentOutcome
  return {
    ...payload,
    ...(payload.failureMessage ? { failureMessage: payload.failureMessage.slice(0, 1200) } : {}),
    ...(comment?.failureMessage
      ? { commentOutcome: { ...comment, failureMessage: comment.failureMessage.slice(0, 1200) } }
      : {}),
  }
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
  metricsReader?: MobilePlatformMetricsReader
  metricsSyncIntervalMs?: number
  accountChecker?: DeviceAccountChecker
  accountCheckIntervalMs?: number
  /** Replays stored phone flows (ADR-0097): calibration tests and scheduled readings. */
  flowRunner?: MobileFlowRunner
  now?: () => number
  heartbeatDevices?: (devices: readonly SchedulerDevice[], signal?: AbortSignal) => Promise<void>
  collectDeviceTelemetry?: (
    serials: readonly string[],
    signal?: AbortSignal,
  ) => Promise<readonly DeviceTelemetryItem[]>
  prepareDevice?: (
    job: ClaimedMobileUploadJob,
    signal?: AbortSignal,
  ) => Promise<{ ok: true } | { ok: false; failureCode: string; failureMessage: string }>
  prepareDeviceForMetrics?: (
    serial: string,
    signal?: AbortSignal,
  ) => Promise<{ ok: true } | { ok: false; failureCode: string; failureMessage: string }>
  captureFallbackScreenshot?: (serial: string) => Promise<CapturedFailureScreenshot | undefined>
  renewIntervalMs?: number
  completeRetryDelaysMs?: readonly number[]
  onStatusChange?: (status: string) => void
}): MultiDeviceUploadScheduler {
  const renewIntervalMs = options.renewIntervalMs ?? MOBILE_UPLOAD_RENEW_INTERVAL_MS
  const completeRetryDelaysMs = options.completeRetryDelaysMs ?? [500, 1500, 5000, 15_000, 30_000]
  const metricsSyncIntervalMs = options.metricsSyncIntervalMs ?? 5 * 60_000
  const accountCheckIntervalMs = options.accountCheckIntervalMs ?? 30_000
  const clock = options.now ?? Date.now
  const inFlightBySerial = new Map<string, Promise<void>>()
  const uploadingSerials = new Set<string>()
  const lastMetricsPollBySerial = new Map<string, number>()
  const lastAccountCheckPollBySerial = new Map<string, number>()
  let lastOnlineCount = 0
  let stopped = false

  function emitStatus() {
    if (!options.onStatusChange) return
    const active = inFlightBySerial.size
    if (active > 0) {
      // A phone is also busy while its accounts or views are read; that is not a post going out.
      const doing =
        uploadingSerials.size > 0 ? `${uploadingSerials.size} HP mengunggah` : `${active} HP sedang dicek`
      options.onStatusChange(`Auto upload aktif · ${doing} (${lastOnlineCount} HP online)`)
    } else if (lastOnlineCount > 0) {
      options.onStatusChange(
        `Auto upload aktif · menunggu jadwal (${lastOnlineCount} HP online)`,
      )
    } else {
      options.onStatusChange('Auto upload aktif · belum ada HP online')
    }
  }

  async function completeJobWithRetry(rawPayload: CompleteJobPayload): Promise<void> {
    const payload = clampFailureText(rawPayload)
    const maxAttempts = completeRetryDelaysMs.length + 1
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        await options.jobsClient.completeJob(payload)
        return
      } catch (error) {
        if (attempt + 1 >= maxAttempts || !isRetryableCompleteError(error)) {
          return
        }
        const backoffMs = completeRetryDelaysMs[attempt] ?? 0
        if (backoffMs > 0) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, backoffMs)
          })
        }
      }
    }
  }

  /**
   * The customer's own upload steps for this phone; the built-in ones only run where there are none.
   * Not knowing is no answer: guessing wrong would take the newest video of somebody's gallery.
   */
  async function loadUploadFlow(
    job: ClaimedMobileUploadJob,
    signal: AbortSignal,
  ): Promise<ActiveUploadFlow | undefined> {
    if ((job.jobKind ?? 'content_upload') !== 'content_upload') return undefined
    if (!options.jobsClient.getUploadFlow || !isMobileFlowTarget(job.platform, 'upload_post')) return undefined
    const claim = { stageId: job.stageId, deviceSerial: job.deviceSerial, claimToken: job.claimToken }
    for (let attempt = 0; ; attempt += 1) {
      try {
        return (await options.jobsClient.getUploadFlow(claim, signal)) ?? undefined
      } catch (error) {
        if (attempt >= completeRetryDelaysMs.length || !isRetryableCompleteError(error)) throw error
        await wait(completeRetryDelaysMs[attempt], undefined, { signal })
      }
    }
  }

  async function executeClaimedJob(job: ClaimedMobileUploadJob, signal?: AbortSignal): Promise<void> {
    uploadingSerials.add(job.deviceSerial)
    let staged: StagedJobMedia | null = null
    let checkpointedPublishing = false
    let renewInFlight = false
    let renewTimer: ReturnType<typeof setInterval> | null = null
    let leaseLostStatus: number | null = null
    const jobAbort = new AbortController()
    const onParentAbort = () => {
      jobAbort.abort(signal?.reason)
    }
    if (signal) {
      if (signal.aborted) jobAbort.abort(signal.reason)
      else signal.addEventListener('abort', onParentAbort, { once: true })
    }
    const jobSignal = jobAbort.signal

    if (renewIntervalMs > 0) {
      renewTimer = setInterval(() => {
        if (renewInFlight || stopped || jobSignal.aborted) return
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
            jobSignal,
          )
          .catch((error) => {
            const status = extractHttpStatus(error)
            if (status === 401 || status === 409) {
              leaseLostStatus = status
              if (renewTimer !== null) {
                clearInterval(renewTimer)
                renewTimer = null
              }
              jobAbort.abort(
                new Error(`Lease pekerjaan ditolak server saat perpanjangan (HTTP ${status})`),
              )
            }
          })
          .finally(() => {
            renewInFlight = false
          })
      }, renewIntervalMs)
    }

    try {
      let finalPayload: CompleteJobPayload | null = null

      try {
        let prepFailed = false
        if (options.prepareDevice) {
          const prep = await options.prepareDevice(job, jobSignal)
          if (!prep.ok) {
            prepFailed = true
            if (leaseLostStatus === null) {
              const shot = await options.captureFallbackScreenshot?.(job.deviceSerial).catch(() => undefined)
              finalPayload = {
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
              }
            }
          }
        }

        if (!prepFailed) {
          let stageFailed = false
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
                username: job.expectedUsername,
                signal: jobSignal,
              })
            } catch (error) {
              stageFailed = true
              if (leaseLostStatus === null) {
                finalPayload = {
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
                }
              }
            }
          }

          if (!stageFailed && staged) {
            jobSignal.throwIfAborted()
            // Before the checkpoint: a failure up to here is known not to have published anything.
            const flow = await loadUploadFlow(job, jobSignal)
            await options.jobsClient.checkpointJob(
              {
                stageId: job.stageId,
                deviceSerial: job.deviceSerial,
                fence: job.fence,
                claimToken: job.claimToken,
                phase: 'publishing',
              },
              jobSignal,
            )
            checkpointedPublishing = true

            const result = await options.uploadDriver(
              job,
              staged,
              jobSignal,
              flow && {
                steps: flow.steps,
                onPrepared: (outcome) =>
                  void completeFlowRun({ ...flow, deviceSerial: job.deviceSerial }, outcome),
              },
            )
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
              finalPayload = {
                stageId: job.stageId,
                deviceSerial: job.deviceSerial,
                fence: job.fence,
                claimToken: job.claimToken,
                outcome: 'published',
                publishedUrl: result.publishedUrl,
                publishedAt: result.publishedAt,
                ...(result.cartAttached ? { cartAttached: true } : {}),
                ...(commentOutcome ? { commentOutcome } : {}),
              }
            } else if (leaseLostStatus === null) {
              const shot =
                result.failureScreenshot ??
                (await options.captureFallbackScreenshot?.(job.deviceSerial).catch(() => undefined))
              finalPayload = {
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
              }
            }
          }
        }
      } catch (error) {
        const errStatus = extractHttpStatus(error)
        if (leaseLostStatus === null && errStatus !== 401 && errStatus !== 409) {
          const shot = await options.captureFallbackScreenshot?.(job.deviceSerial).catch(() => undefined)
          finalPayload = {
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
          }
        }
      }

      // Report final outcome outside the driver try/catch so transient HTTP 5xx/network errors
      // are retried cleanly and can never overwrite a confirmed `published` result with `uncertain`.
      if (finalPayload) {
        await completeJobWithRetry(finalPayload)
      }
    } finally {
      signal?.removeEventListener('abort', onParentAbort)
      if (renewTimer !== null) clearInterval(renewTimer)
      if (staged) {
        await staged.cleanup().catch(() => {})
      }
      uploadingSerials.delete(job.deviceSerial)
      inFlightBySerial.delete(job.deviceSerial)
      emitStatus()
    }
  }

  async function executeMetricsSyncBatch(
    deviceSerial: string,
    items: readonly ClaimedMetricsSyncItem[],
    signal?: AbortSignal,
  ): Promise<void> {
    if (!options.metricsReader || !options.jobsClient.completeMetricsSync || items.length === 0) return
    try {
      if (options.prepareDeviceForMetrics) {
        const prep = await options.prepareDeviceForMetrics(deviceSerial, signal)
        if (!prep.ok) {
          await options.jobsClient
            .completeMetricsSync(
              {
                deviceSerial,
                results: items.map((item) => ({
                  unggahanId: item.unggahanId,
                  ok: false,
                  error: prep.failureMessage,
                })),
              },
              signal,
            )
            .catch(() => {})
          return
        }
      }
      const results: CompleteMetricsSyncItem[] = []
      for (const item of items) {
        if (stopped || signal?.aborted) break
        const read = await options.metricsReader(item, signal)
        results.push({
          unggahanId: item.unggahanId,
          ok: read.ok,
          ...(read.metrics ? { metrics: read.metrics } : {}),
          ...(read.error ? { error: read.error } : {}),
        })
      }
      if (results.length > 0) {
        await options.jobsClient
          .completeMetricsSync({ deviceSerial, results }, signal)
          .catch(() => {})
      }
    } finally {
      inFlightBySerial.delete(deviceSerial)
      emitStatus()
    }
  }

  async function executeAccountCheck(
    check: ClaimedDeviceAccountCheck,
    signal?: AbortSignal,
  ): Promise<void> {
    if (!options.accountChecker || !options.jobsClient.completeAccountCheck) return
    try {
      if (options.prepareDeviceForMetrics) {
        const prep = await options.prepareDeviceForMetrics(check.deviceSerial, signal)
        if (!prep.ok) {
          await options.jobsClient
            .completeAccountCheck(
              {
                deviceSerial: check.deviceSerial,
                results: check.platforms.map((platform) => ({
                  platform,
                  appInstalled: true,
                  loginState: 'check_failed',
                  activeHandle: null,
                  statusMessage: prep.failureMessage,
                })),
              },
              signal,
            )
            .catch(() => {})
          return
        }
      }
      const results = await options.accountChecker(check, signal)
      if (results.length > 0) {
        await options.jobsClient
          .completeAccountCheck({ deviceSerial: check.deviceSerial, results }, signal)
          .catch(() => {})
      }
    } finally {
      inFlightBySerial.delete(check.deviceSerial)
      emitStatus()
    }
  }

  /** Reports how a flow went. A lost report must never disturb the phone's own work. */
  async function completeFlowRun(
    claim: { runId: string; claimToken: string; deviceSerial: string },
    outcome: MobileFlowOutcome,
  ): Promise<void> {
    await options.jobsClient
      .completeFlowRun?.({
        runId: claim.runId,
        claimToken: claim.claimToken,
        deviceSerial: claim.deviceSerial,
        ok: outcome.ok,
        steps: outcome.steps,
        stepFault: outcome.stepFault,
        ...(Object.keys(outcome.metrics).length > 0 ? { metrics: outcome.metrics } : {}),
        ...(outcome.failedStepId ? { failedStepId: outcome.failedStepId } : {}),
        ...(outcome.message ? { message: outcome.message.slice(0, 300) } : {}),
        ...(outcome.screen ? { failureScreen: outcome.screen } : {}),
        ...(outcome.screenshot
          ? {
              failureScreenshotBase64: outcome.screenshot.base64,
              failureScreenshotMimeType: outcome.screenshot.mimeType,
            }
          : {}),
      })
      .catch(() => {})
  }

  const stoppedOutcome = (message: string): MobileFlowOutcome => ({
    ok: false,
    steps: [],
    metrics: {},
    stepFault: false,
    message,
  })

  /** Replays an upload flow with a real Content, through the real driver, without publishing. */
  async function rehearseUpload(run: ClaimedUploadTest, hooks: FlowHooks): Promise<MobileFlowOutcome> {
    const { signal } = hooks
    const nowIso = new Date(clock()).toISOString()
    let staged: StagedJobMedia | null = null
    try {
      staged = await options.mediaStager.stageJobMediaToDevice({
        jobId: run.runId,
        queueId: run.runId,
        expectedSerial: run.deviceSerial,
        username: run.upload.expectedUsername,
        signal,
      })
      let outcome: MobileFlowOutcome | null = null
      const result = await options.uploadDriver(
        {
          ...run.upload,
          accountId: run.upload.accountId ?? 'flow-test',
          expectedUsername: run.upload.expectedUsername ?? '',
          jobKind: 'content_upload',
          stageId: run.runId,
          queueId: run.runId,
          workspaceId: 'flow-test',
          deviceId: 'flow-test',
          deviceName: run.deviceName,
          deviceSerial: run.deviceSerial,
          slotNumber: 1,
          platform: run.platform,
          scheduledAt: nowIso,
          claimToken: run.claimToken,
          fence: 1,
          leaseExpiresAt: nowIso,
        },
        staged,
        signal,
        {
          steps: run.steps,
          rehearsal: true,
          onStep: hooks.onStep,
          onPrepared: (prepared) => {
            outcome = prepared
          },
        },
      )
      // Without an outcome the driver stopped earlier: phone, app or account trouble.
      return outcome ?? stoppedOutcome(result.outcome === 'published' ? '' : result.failureMessage)
    } catch (error) {
      return stoppedOutcome(sanitizeFailureMessage(error, 'Video contoh gagal disalin ke HP'))
    } finally {
      await staged?.cleanup().catch(() => {})
    }
  }

  async function executeFlowRun(run: ClaimedFlowRun, signal?: AbortSignal): Promise<void> {
    const { flowRunner, jobsClient } = options
    try {
      const prep = await options.prepareDeviceForMetrics?.(run.deviceSerial, signal)
      if (prep && !prep.ok) {
        await completeFlowRun(run, stoppedOutcome(prep.failureMessage))
        return
      }
      const hooks: FlowHooks = {
        signal,
        // Only a test has someone watching; scheduled readings stay quiet until they finish.
        ...(run.mode === 'test' && jobsClient.reportFlowStep
          ? {
              onStep: async (stepId, status, message) => {
                await jobsClient.reportFlowStep?.(
                  {
                    runId: run.runId,
                    deviceSerial: run.deviceSerial,
                    claimToken: run.claimToken,
                    stepId,
                    status,
                    ...(message ? { message: message.slice(0, 300) } : {}),
                  },
                  signal,
                )
              },
            }
          : {}),
      }
      if (run.kind !== 'read_metrics') await completeFlowRun(run, await rehearseUpload(run, hooks))
      else if (flowRunner) await completeFlowRun(run, await flowRunner(run, hooks))
    } finally {
      inFlightBySerial.delete(run.deviceSerial)
      emitStatus()
    }
  }

  /** Leaves an example video on the phone while an agent is learning to upload. */
  async function executeFlowPreparation(preparation: FlowPreparation, signal?: AbortSignal): Promise<void> {
    const { runId, deviceSerial, claimToken } = preparation
    let failure: string | null = null
    try {
      await options.mediaStager.stageJobMediaToDevice({
        jobId: runId,
        queueId: runId,
        expectedSerial: deviceSerial,
        signal,
      })
    } catch (error) {
      failure = sanitizeFailureMessage(error, 'Video contoh gagal disalin ke HP').slice(0, 300)
    }
    await options.jobsClient
      .completeFlowPreparation?.({
        runId,
        deviceSerial,
        claimToken,
        ok: failure === null,
        ...(failure ? { message: failure } : {}),
      })
      .catch(() => {})
    inFlightBySerial.delete(deviceSerial)
    emitStatus()
  }

  async function pollFlowWork(serials: readonly string[], signal?: AbortSignal): Promise<void> {
    if (serials.length === 0 || !options.flowRunner || !options.jobsClient.pollDueFlowRuns) return
    const work = await options.jobsClient.pollDueFlowRuns(serials, signal).catch(() => null)
    if (!work) return
    // Old example videos go first, so the gallery shows only the one the next run needs.
    await Promise.all(
      work.cleanups.map(({ runId, deviceSerial }) =>
        options.mediaStager.cleanupJobMedia({ jobId: runId, expectedSerial: deviceSerial, signal }).catch(() => {}),
      ),
    )
    for (const run of work.runs) {
      if (inFlightBySerial.has(run.deviceSerial)) continue
      inFlightBySerial.set(run.deviceSerial, executeFlowRun(run, signal))
    }
    for (const preparation of work.preparations) {
      if (inFlightBySerial.has(preparation.deviceSerial)) continue
      inFlightBySerial.set(preparation.deviceSerial, executeFlowPreparation(preparation, signal))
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

      const nameBySerial = new Map(devices.map((device) => [device.id, device.name.trim().slice(0, 100)]))
      const deviceTelemetry = options.collectDeviceTelemetry
        ? (await options.collectDeviceTelemetry(idleSerials, signal).catch(() => [])).map((item) => ({
            ...item,
            ...(nameBySerial.get(item.serial) ? { name: nameBySerial.get(item.serial) } : {}),
          }))
        : undefined
      const claimedJobs = await options.jobsClient.pollDueJobs(idleSerials, signal, deviceTelemetry)
      let startedCount = 0
      for (const job of claimedJobs) {
        if (inFlightBySerial.has(job.deviceSerial)) continue
        startedCount += 1
        const worker = executeClaimedJob(job, signal)
        inFlightBySerial.set(job.deviceSerial, worker)
      }

      await pollFlowWork(
        idleSerials.filter((serial) => !inFlightBySerial.has(serial)),
        signal,
      )

      if (options.accountChecker && options.jobsClient.pollDueAccountChecks) {
        const nowMs = clock()
        const checkEligibleSerials = idleSerials.filter(
          (serial) =>
            !inFlightBySerial.has(serial) &&
            nowMs - (lastAccountCheckPollBySerial.get(serial) ?? 0) >= accountCheckIntervalMs,
        )
        if (checkEligibleSerials.length > 0) {
          for (const serial of checkEligibleSerials) {
            lastAccountCheckPollBySerial.set(serial, nowMs)
          }
          const dueChecks = await options.jobsClient
            .pollDueAccountChecks(checkEligibleSerials, signal)
            .catch(() => [])
          for (const check of dueChecks) {
            if (inFlightBySerial.has(check.deviceSerial)) continue
            const worker = executeAccountCheck(check, signal)
            inFlightBySerial.set(check.deviceSerial, worker)
          }
        }
      }

      if (options.metricsReader && options.jobsClient.pollDueMetricsSync) {
        const nowMs = clock()
        const metricsEligibleSerials = idleSerials.filter(
          (serial) =>
            !inFlightBySerial.has(serial) &&
            nowMs - (lastMetricsPollBySerial.get(serial) ?? 0) >= metricsSyncIntervalMs,
        )
        if (metricsEligibleSerials.length > 0) {
          for (const serial of metricsEligibleSerials) {
            lastMetricsPollBySerial.set(serial, nowMs)
          }
          const dueMetrics = await options.jobsClient
            .pollDueMetricsSync(metricsEligibleSerials, signal)
            .catch(() => [])
          const bySerial = new Map<string, ClaimedMetricsSyncItem[]>()
          for (const item of dueMetrics) {
            if (inFlightBySerial.has(item.deviceSerial)) continue
            const list = bySerial.get(item.deviceSerial) ?? []
            list.push(item)
            bySerial.set(item.deviceSerial, list)
          }
          for (const [serial, batch] of bySerial.entries()) {
            const worker = executeMetricsSyncBatch(serial, batch, signal)
            inFlightBySerial.set(serial, worker)
          }
        }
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
