import { z } from 'zod'
import {
  calibrationPatternSchema,
  CALIBRATION_PLATFORM_SCHEMA,
  type CalibrationPlatform,
} from './mobile-calibration'

/**
 * Phone flows as data (ADR-0097).
 *
 * A flow is an ordered list of steps picked from a small closed set of actions. It is written
 * once by the customer's own agent during calibration, stored per phone, and then replayed by
 * the connector without any AI call. Free-form scripts are deliberately not representable.
 */

export const MOBILE_FLOW_KINDS = ['read_metrics'] as const
export type MobileFlowKind = (typeof MOBILE_FLOW_KINDS)[number]
export const mobileFlowKindSchema = z.enum(MOBILE_FLOW_KINDS)

/** Which platform/kind pairs run from a stored flow. Everything else still uses built-in code. */
export const MOBILE_FLOW_TARGETS: readonly { platform: CalibrationPlatform; kind: MobileFlowKind }[] = [
  { platform: 'shopee', kind: 'read_metrics' },
]

export function isMobileFlowTarget(platform: string, kind: string): boolean {
  return MOBILE_FLOW_TARGETS.some((target) => target.platform === platform && target.kind === kind)
}

export const FLOW_METRICS = ['views', 'likes', 'comments', 'shares', 'saves'] as const
export type FlowMetric = (typeof FLOW_METRICS)[number]

export const MAX_FLOW_STEPS = 25
/** Shorter captions match unrelated posts, so `tap_post` refuses them. */
export const MIN_CAPTION_MATCH_LENGTH = 6

const locatorSchema = z.array(calibrationPatternSchema).min(1).max(6)

export const mobileFlowActionSchema = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('open_app') }),
  z.strictObject({ do: z.literal('open_post') }),
  z.strictObject({ do: z.literal('open_profile') }),
  z.strictObject({ do: z.literal('tap'), target: locatorSchema }),
  z.strictObject({ do: z.literal('tap_post') }),
  z.strictObject({
    do: z.literal('wait_for'),
    target: locatorSchema,
    timeoutMs: z.number().int().min(1000).max(20_000).optional(),
  }),
  z.strictObject({ do: z.literal('wait'), ms: z.number().int().min(300).max(10_000) }),
  z.strictObject({
    do: z.literal('scroll'),
    direction: z.enum(['up', 'down']),
    times: z.number().int().min(1).max(5).optional(),
  }),
  z.strictObject({ do: z.literal('back') }),
  z.strictObject({ do: z.literal('close_popup'), target: locatorSchema.optional() }),
  z.strictObject({
    do: z.literal('read'),
    metric: z.enum(FLOW_METRICS),
    target: locatorSchema,
    /** Where the number sits relative to the matched element. */
    number: z.enum(['self', 'above', 'below', 'left', 'right']).optional(),
  }),
])

export type MobileFlowAction = z.infer<typeof mobileFlowActionSchema>

export const mobileFlowStepSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, 'Id langkah hanya huruf kecil, angka, - dan _'),
  title: z.string().trim().min(1).max(80),
  optional: z.boolean().optional(),
  action: mobileFlowActionSchema,
})

export type MobileFlowStep = z.infer<typeof mobileFlowStepSchema>

/**
 * Controls a read-only flow must never touch. Checked when a flow is saved (against its
 * locators) and again right before every tap (against the element found on the real screen).
 */
const READ_ONLY_BLOCKED_PATTERN =
  /\b(?:posting|terbitkan|publish|unggah|upload|hapus|delete|remove|kirim|send|beli|checkout|bayar|pay|ikuti|follow|like|suka|simpan|save|keluar|log ?out|laporkan|report|blokir|block|edit|ubah|transfer|tarik saldo|withdraw|voucher|klaim|claim)\b/i

/** Splits `btn_likeVideo` into words so resource ids hit the same word-boundary rules as labels. */
function spacedWords(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ')
}

/** Returns the forbidden word, or null when a read-only flow may tap this control. */
export function findBlockedTapWord(...values: readonly string[]): string | null {
  for (const value of values) {
    const hit = READ_ONLY_BLOCKED_PATTERN.exec(spacedWords(value))
    if (hit) return hit[0].toLowerCase()
  }
  return null
}

/** A resource id carries its package name; only the last segment describes the control. */
export function resourceIdName(identifier: string): string {
  return identifier.slice(identifier.lastIndexOf('/') + 1)
}

export const mobileFlowStepsSchema = z
  .array(mobileFlowStepSchema)
  .min(2)
  .max(MAX_FLOW_STEPS)
  .superRefine((steps, ctx) => {
    const seen = new Set<string>()
    let postOpened = false
    let hasRequiredRead = false
    steps.forEach((step, index) => {
      const fail = (message: string) => ctx.addIssue({ code: 'custom', path: [index], message })
      if (seen.has(step.id)) fail(`Id langkah "${step.id}" dipakai dua kali`)
      seen.add(step.id)

      const { action } = step
      if (action.do === 'open_post' || action.do === 'tap_post') {
        // Skipping the step that selects the post would read numbers from whatever is on screen.
        if (step.optional) fail('Langkah yang membuka postingan tidak boleh opsional')
        postOpened = true
      }
      if (action.do === 'open_app' || action.do === 'open_profile') postOpened = false
      if (action.do === 'read') {
        if (!postOpened) {
          fail('Postingan harus dibuka dulu (open_post atau tap_post) sebelum membaca angka')
        }
        if (!step.optional) hasRequiredRead = true
      }
      if (action.do === 'tap' || (action.do === 'close_popup' && action.target)) {
        const blocked = findBlockedTapWord(
          ...(action.target ?? []).map((pattern) => resourceIdName(pattern.replace(/^(?:re|id|exact):/, ''))),
        )
        if (blocked) fail(`Alur baca performa tidak boleh menekan tombol "${blocked}"`)
      }
    })
    if (!hasRequiredRead) {
      ctx.addIssue({ code: 'custom', message: 'Minimal satu angka wajib dibaca (langkah read tanpa optional)' })
    }
  })

/** The post a run works on. Resolved by the server; flows only refer to it by action name. */
export const mobileFlowPostSchema = z.strictObject({
  unggahanId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  linkUpload: z.string().min(1).max(2048),
  /** False when only the profile link was captured at upload time. */
  isPostLink: z.boolean(),
  captionSnippet: z.string().max(300).nullable(),
  expectedUsername: z.string().min(1).max(120),
})

export type MobileFlowPost = z.infer<typeof mobileFlowPostSchema>

/** Whether these steps can find this post at all. A mismatch is not the flow's fault. */
export function canFlowReachPost(
  steps: readonly MobileFlowStep[],
  post: Pick<MobileFlowPost, 'isPostLink' | 'captionSnippet'>,
): boolean {
  return steps.every((step) => {
    if (step.action.do === 'open_post') return post.isPostLink
    if (step.action.do === 'tap_post') {
      return (post.captionSnippet?.trim().length ?? 0) >= MIN_CAPTION_MATCH_LENGTH
    }
    return true
  })
}

export const FLOW_STEP_STATUSES = ['waiting', 'running', 'ok', 'skipped', 'failed'] as const
export type FlowStepStatus = (typeof FLOW_STEP_STATUSES)[number]

const runIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const serialSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.:-]{1,128}$/)
  .refine((value) => !value.startsWith('-'), 'Serial cannot start with dash')
const claimTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const metricsSchema = z.partialRecord(z.enum(FLOW_METRICS), z.number().int().min(0).max(10_000_000_000))

export type FlowMetrics = z.infer<typeof metricsSchema>

export const flowStepResultSchema = z.strictObject({
  id: mobileFlowStepSchema.shape.id,
  status: z.enum(['ok', 'skipped', 'failed']),
  message: z.string().max(300).optional(),
})

export type FlowStepResult = z.infer<typeof flowStepResultSchema>

export const claimedFlowRunSchema = z.strictObject({
  runId: runIdSchema,
  mode: z.enum(['test', 'live']),
  platform: CALIBRATION_PLATFORM_SCHEMA,
  kind: mobileFlowKindSchema,
  deviceName: z.string().min(1).max(120),
  deviceSerial: serialSchema,
  steps: mobileFlowStepsSchema,
  post: mobileFlowPostSchema,
  claimToken: claimTokenSchema,
})

export type ClaimedFlowRun = z.infer<typeof claimedFlowRunSchema>

export const pollDueFlowRunsRequestSchema = z.strictObject({
  action: z.literal('poll_due_flow_runs'),
  idleSerials: z.array(serialSchema).max(32),
})

export const reportFlowStepRequestSchema = z.strictObject({
  action: z.literal('report_flow_step'),
  runId: runIdSchema,
  deviceSerial: serialSchema,
  claimToken: claimTokenSchema,
  stepId: mobileFlowStepSchema.shape.id,
  status: z.enum(['running', 'ok', 'skipped', 'failed']),
  message: z.string().max(300).optional(),
})

export const completeFlowRunRequestSchema = z.strictObject({
  action: z.literal('complete_flow_run'),
  runId: runIdSchema,
  deviceSerial: serialSchema,
  claimToken: claimTokenSchema,
  ok: z.boolean(),
  steps: z.array(flowStepResultSchema).max(MAX_FLOW_STEPS),
  metrics: metricsSchema.optional(),
  failedStepId: mobileFlowStepSchema.shape.id.optional(),
  /** True when the screen no longer matches the step; false for phone, login or network trouble. */
  stepFault: z.boolean(),
  message: z.string().max(300).optional(),
  failureScreenshotBase64: z.string().min(16).max(7_000_000).optional(),
  failureScreenshotMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
})

export type ReportFlowStepInput = Omit<z.infer<typeof reportFlowStepRequestSchema>, 'action'>
export type CompleteFlowRunInput = Omit<z.infer<typeof completeFlowRunRequestSchema>, 'action'>

export const pollDueFlowRunsResponseSchema = z.strictObject({
  runs: z.array(claimedFlowRunSchema).max(16),
})

export const flowAcknowledgedResponseSchema = z.strictObject({ ok: z.literal(true) })
