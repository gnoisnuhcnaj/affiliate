import { z } from 'zod'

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
  batteryPercent: z.number().int().min(0).max(100).nullable().optional(),
  freeStorageMb: z.number().int().min(0).max(10_000_000).nullable().optional(),
  screenLocked: z.boolean().nullable().optional(),
})

export type DeviceTelemetryItem = z.infer<typeof deviceTelemetryItemSchema>

export const pollDueJobsRequestSchema = z.strictObject({
  action: z.literal('poll_due_jobs'),
  onlineSerials: z.array(serialSchema).max(32),
  deviceTelemetry: z.array(deviceTelemetryItemSchema).max(32).optional(),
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
  failureMessage: z.string().max(500).optional(),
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
  failureMessage: z.string().max(500).optional(),
  failureScreenshotBase64: z.string().min(16).max(7_000_000).optional(),
  failureScreenshotMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
  commentOutcome: mobileCommentOutcomeSchema.optional(),
})

export const mobileUploadJobRequestSchema = z.discriminatedUnion('action', [
  pollDueJobsRequestSchema,
  checkpointJobRequestSchema,
  completeJobRequestSchema,
])

export type MobileUploadJobRequest = z.infer<typeof mobileUploadJobRequestSchema>

export const pollDueJobsResponseSchema = z.strictObject({
  jobs: z.array(claimedMobileUploadJobSchema),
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
