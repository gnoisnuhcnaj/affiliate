import { z } from 'zod'
import { mobileCalibrationConfigSchema } from './mobile-calibration'
import {
  completeFlowPreparationRequestSchema,
  completeFlowRunRequestSchema,
  getUploadFlowRequestSchema,
  pollDueFlowRunsRequestSchema,
  reportFlowStepRequestSchema,
} from './mobile-flow'

export const MOBILE_UPLOAD_LEASE_MS = 180_000
export const MOBILE_UPLOAD_LEASE_GRACE_MS = 30_000
export const MOBILE_UPLOAD_RENEW_INTERVAL_MS = 45_000
export const MOBILE_SCHEDULE_MISSED_GRACE_MS = 60 * 60_000

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const serialSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.:-]{1,128}$/)
  .refine((value) => !value.startsWith('-'), 'Serial cannot start with dash')
const claimTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const mobilePlatformSchema = z.enum(['tiktok', 'instagram', 'facebook', 'shopee'])

export const claimedMobileUploadJobSchema = z.strictObject({
  jobKind: z.enum(['content_upload', 'tiktok_cart', 'mobile_comment']).optional(),
  stageId: idSchema,
  queueId: idSchema,
  unggahanId: idSchema.nullable().optional(),
  targetPostUrl: z.string().max(2048).nullable().optional(),
  contentId: idSchema,
  contentCode: z.string().nullable(),
  workspaceId: idSchema,
  deviceId: idSchema,
  deviceName: z.string().min(1).max(120),
  deviceSerial: serialSchema,
  slotNumber: z.union([z.literal(1), z.literal(2)]),
  accountId: idSchema,
  expectedUsername: z.string().min(1).max(120),
  platform: mobilePlatformSchema,
  caption: z.string().max(10_000),
  commentText: z.string().max(10_000).optional(),
  productNames: z.array(z.string().max(250)).max(50),
  scheduledAt: z.string().min(1).max(64),
  claimToken: claimTokenSchema,
  fence: z.number().int().positive(),
  leaseExpiresAt: z.string().min(1).max(64),
})

export type ClaimedMobileUploadJob = z.infer<typeof claimedMobileUploadJobSchema>

export const deviceTelemetryItemSchema = z.strictObject({
  serial: serialSchema,
  /** Known once the phone allowed this PC; replaces the placeholder it was first listed with. */
  name: z.string().trim().min(1).max(100).optional(),
  batteryPercent: z.number().int().min(0).max(100).nullable().optional(),
  freeStorageMb: z.number().int().min(0).max(10_000_000).nullable().optional(),
  screenLocked: z.boolean().nullable().optional(),
})

export type DeviceTelemetryItem = z.infer<typeof deviceTelemetryItemSchema>

export const pollDueJobsRequestSchema = z.strictObject({
  action: z.literal('poll_due_jobs'),
  onlineSerials: z.array(serialSchema).max(32),
  deviceTelemetry: z.array(deviceTelemetryItemSchema).max(32).optional(),
  connectorBundleSha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
})

export const checkpointJobRequestSchema = z.strictObject({
  action: z.literal('checkpoint_job'),
  stageId: idSchema,
  deviceSerial: serialSchema,
  fence: z.number().int().positive(),
  claimToken: claimTokenSchema,
  phase: z.enum(['publishing', 'renew']),
})

export const mobileCommentOutcomeSchema = z.strictObject({
  status: z.enum(['posted', 'failed', 'uncertain']),
  commentUrl: z.string().max(2048).optional(),
  commentedAt: z.string().max(64).optional(),
  failureCode: z.string().max(100).optional(),
  failureMessage: z.string().max(1200).optional(),
  failureScreenshotBase64: z.string().min(16).max(7_000_000).optional(),
  failureScreenshotMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
})

export type MobileCommentOutcome = z.infer<typeof mobileCommentOutcomeSchema>

export const completeJobRequestSchema = z.strictObject({
  action: z.literal('complete_job'),
  stageId: idSchema,
  deviceSerial: serialSchema,
  fence: z.number().int().positive(),
  claimToken: claimTokenSchema,
  outcome: z.enum(['published', 'failed', 'uncertain']),
  publishedUrl: z.string().max(2048).optional(),
  publishedAt: z.string().max(64).optional(),
  failureCode: z.string().max(100).optional(),
  failureMessage: z.string().max(1200).optional(),
  failureScreenshotBase64: z.string().min(16).max(7_000_000).optional(),
  failureScreenshotMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
  cartAttached: z.boolean().optional(),
  commentOutcome: mobileCommentOutcomeSchema.optional(),
})

export const claimedMetricsSyncItemSchema = z.strictObject({
  unggahanId: idSchema,
  deviceId: idSchema,
  deviceName: z.string().min(1).max(120),
  deviceSerial: serialSchema,
  slotNumber: z.union([z.literal(1), z.literal(2)]),
  platform: z.enum(['tiktok', 'instagram']),
  expectedUsername: z.string().min(1).max(120),
  linkUpload: z.string().min(1).max(2048),
  captionSnippet: z.string().max(300).nullable().optional(),
})

export type ClaimedMetricsSyncItem = z.infer<typeof claimedMetricsSyncItemSchema>

export const syncedPostMetricsSchema = z.strictObject({
  views: z.number().int().min(0).max(10_000_000_000).optional(),
  likes: z.number().int().min(0).max(10_000_000_000).optional(),
  comments: z.number().int().min(0).max(10_000_000_000).optional(),
  shares: z.number().int().min(0).max(10_000_000_000).optional(),
  saves: z.number().int().min(0).max(10_000_000_000).optional(),
})

export type SyncedPostMetrics = z.infer<typeof syncedPostMetricsSchema>

export const pollDueMetricsSyncRequestSchema = z.strictObject({
  action: z.literal('poll_due_metrics_sync'),
  idleSerials: z.array(serialSchema).max(32),
})

export const completeMetricsSyncItemSchema = z.strictObject({
  unggahanId: idSchema,
  ok: z.boolean(),
  metrics: syncedPostMetricsSchema.optional(),
  error: z.string().max(300).optional(),
})

export type CompleteMetricsSyncItem = z.infer<typeof completeMetricsSyncItemSchema>

export const completeMetricsSyncRequestSchema = z.strictObject({
  action: z.literal('complete_metrics_sync'),
  deviceSerial: serialSchema,
  results: z.array(completeMetricsSyncItemSchema).min(1).max(20),
})

export const claimedDeviceAccountCheckSchema = z.strictObject({
  deviceId: idSchema,
  deviceName: z.string().min(1).max(120),
  deviceSerial: serialSchema,
  platforms: z.array(mobilePlatformSchema).min(1).max(4),
  reason: z.enum(['manual', 'daily']),
})

export type ClaimedDeviceAccountCheck = z.infer<typeof claimedDeviceAccountCheckSchema>

export const devicePlatformCheckResultSchema = z.strictObject({
  platform: mobilePlatformSchema,
  appInstalled: z.boolean(),
  loginState: z.enum(['logged_in', 'logged_out', 'app_missing', 'check_failed']),
  activeHandle: z.string().max(120).nullable().optional(),
  statusMessage: z.string().max(300).nullable().optional(),
})

export type DevicePlatformCheckResult = z.infer<typeof devicePlatformCheckResultSchema>

export const pollDueAccountChecksRequestSchema = z.strictObject({
  action: z.literal('poll_due_account_checks'),
  idleSerials: z.array(serialSchema).max(32),
})

export const completeAccountCheckRequestSchema = z.strictObject({
  action: z.literal('complete_account_check'),
  deviceSerial: serialSchema,
  results: z.array(devicePlatformCheckResultSchema).min(1).max(4),
})

export const mobileUploadJobRequestSchema = z.discriminatedUnion('action', [
  pollDueJobsRequestSchema,
  checkpointJobRequestSchema,
  completeJobRequestSchema,
  pollDueMetricsSyncRequestSchema,
  completeMetricsSyncRequestSchema,
  pollDueAccountChecksRequestSchema,
  completeAccountCheckRequestSchema,
  pollDueFlowRunsRequestSchema,
  reportFlowStepRequestSchema,
  completeFlowRunRequestSchema,
  completeFlowPreparationRequestSchema,
  getUploadFlowRequestSchema,
])

export type MobileUploadJobRequest = z.infer<typeof mobileUploadJobRequestSchema>

export const pollDueJobsResponseSchema = z.strictObject({
  jobs: z.array(claimedMobileUploadJobSchema),
  calibration: mobileCalibrationConfigSchema.optional(),
})

export const checkpointJobResponseSchema = z.strictObject({
  ok: z.literal(true),
  leaseExpiresAt: z.string().min(1).max(64),
})

export const completeJobResponseSchema = z.strictObject({
  ok: z.literal(true),
  status: z.enum(['completed', 'failed', 'unknown']),
  unggahanId: z.string().nullable().optional(),
  failureScreenshotKey: z.string().nullable().optional(),
})

export const pollDueMetricsSyncResponseSchema = z.strictObject({
  items: z.array(claimedMetricsSyncItemSchema).max(20),
  calibration: mobileCalibrationConfigSchema.optional(),
})

export const completeMetricsSyncResponseSchema = z.strictObject({
  ok: z.literal(true),
  updatedCount: z.number().int().min(0),
})

export const pollDueAccountChecksResponseSchema = z.strictObject({
  checks: z.array(claimedDeviceAccountCheckSchema).max(16),
  calibration: mobileCalibrationConfigSchema.optional(),
})

export const completeAccountCheckResponseSchema = z.strictObject({
  ok: z.literal(true),
  updatedPlatforms: z.number().int().min(0),
  autoLinkedCount: z.number().int().min(0),
})
