import { z } from 'zod'
import {
  calibrationPatternSchema,
  CALIBRATION_PLATFORM_SCHEMA,
  type CalibrationPlatform,
} from './mobile-calibration'

/**
 * Phone flows as data (ADR-0097, ADR-0098).
 *
 * A flow is an ordered list of steps picked from a small closed set of actions. It is written
 * once by the customer's own agent during calibration, stored per phone, and then replayed by
 * the connector without any AI call. Free-form scripts are deliberately not representable.
 */

export const MOBILE_FLOW_KINDS = ['read_metrics', 'upload_post', 'upload_photos'] as const
export type MobileFlowKind = (typeof MOBILE_FLOW_KINDS)[number]
export const mobileFlowKindSchema = z.enum(MOBILE_FLOW_KINDS)

/** Apps show other screens for photos than for a video, so each has steps of its own (ADR-0109). */
export const UPLOAD_FLOW_KINDS = ['upload_post', 'upload_photos'] as const
export type UploadFlowKind = (typeof UPLOAD_FLOW_KINDS)[number]

export function isUploadKind(kind: string): kind is UploadFlowKind {
  return (UPLOAD_FLOW_KINDS as readonly string[]).includes(kind)
}

/** The kind of steps that can upload these files, or null for a mix of photos and videos. */
export function uploadKindFor(media: readonly ('photo' | 'video')[]): UploadFlowKind | null {
  if (media.length === 1 && media[0] === 'video') return 'upload_post'
  return media.length > 0 && media.every((kind) => kind === 'photo') ? 'upload_photos' : null
}

/** Which platform/kind pairs can run from a stored flow. Everything else uses built-in code. */
export const MOBILE_FLOW_TARGETS: readonly { platform: CalibrationPlatform; kind: MobileFlowKind }[] = [
  { platform: 'shopee', kind: 'upload_post' },
  { platform: 'shopee', kind: 'read_metrics' },
  { platform: 'tiktok', kind: 'upload_post' },
  { platform: 'instagram', kind: 'upload_post' },
  { platform: 'facebook', kind: 'upload_post' },
  { platform: 'tiktok', kind: 'upload_photos' },
  { platform: 'instagram', kind: 'upload_photos' },
]

/**
 * Only Shopee attaches products while uploading, and it refuses a video without one (ADR-0026).
 * TikTok goes out organic first, Instagram and Facebook have no cart (ADR-0094).
 */
export function flowNeedsProducts(platform: string): boolean {
  return platform === 'shopee'
}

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
  z.strictObject({
    do: z.literal('tap'),
    target: locatorSchema,
    /** For a switch that some phones already have on: pressing it then would turn it off. */
    unlessSelected: z.boolean().optional(),
  }),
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
  /** Picks the video the connector just copied to the gallery. */
  z.strictObject({ do: z.literal('pick_media'), target: locatorSchema.optional() }),
  /**
   * Picks every photo the connector just copied, in order. Only works inside the album of that name:
   * one photo more on the screen, such as somebody's private one, stops the flow. The target is what
   * to press on one tile, and every tile has it.
   */
  z.strictObject({
    do: z.literal('pick_photos'),
    target: locatorSchema,
    /** The app already picked the newest photo by itself; pressing it again would drop it. */
    firstPicked: z.boolean().optional(),
  }),
  /** The text itself always comes from the scheduled Content, never from the flow. */
  z.strictObject({ do: z.literal('type_caption'), target: locatorSchema }),
  z.strictObject({ do: z.literal('type_product'), target: locatorSchema }),
  /** Taps the button closest to the product's title, or the title itself without a target. */
  z.strictObject({ do: z.literal('tap_product'), target: locatorSchema.optional() }),
  /** Only says where the publish button is. The connector decides whether to press it. */
  z.strictObject({ do: z.literal('publish'), target: locatorSchema }),
])

export type MobileFlowAction = z.infer<typeof mobileFlowActionSchema>

const NAVIGATION_ACTIONS = ['tap', 'wait_for', 'wait', 'scroll', 'back', 'close_popup'] as const
const ALLOWED_ACTIONS: Record<MobileFlowKind, readonly MobileFlowAction['do'][]> = {
  read_metrics: [...NAVIGATION_ACTIONS, 'open_app', 'open_post', 'open_profile', 'tap_post', 'read'],
  // No open_app: the connector itself opens the app on the right account before step one.
  upload_post: [...NAVIGATION_ACTIONS, 'pick_media', 'type_caption', 'type_product', 'tap_product', 'publish'],
  upload_photos: [...NAVIGATION_ACTIONS, 'pick_photos', 'type_caption', 'publish'],
}

export const mobileFlowStepSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, 'Id langkah hanya huruf kecil, angka, - dan _'),
  title: z.string().trim().min(1).max(80),
  optional: z.boolean().optional(),
  /** Neighbouring steps with this mark are repeated together, once per product. */
  each: z.literal('product').optional(),
  action: mobileFlowActionSchema,
})

export type MobileFlowStep = z.infer<typeof mobileFlowStepSchema>

// Uploading needs "Simpan", "Upload" and "Edit" on the way; what goes public stays blocked.
const UPLOAD_BLOCKED_TAPS =
  /\b(?:post|posting|terbitkan|tayangkan|publish|bagikan|share|(?:unggah|upload) sekarang|(?:mulai|go) live|your story|(?:cerita|story) (?:anda|kamu)|kirim|send|hapus|delete|remove|beli|checkout|bayar|pay|ikuti|follow|like|suka|keluar|log ?out|laporkan|report|blokir|block|transfer|tarik saldo|withdraw|voucher|klaim|claim)\b/i

/**
 * Controls a flow must never touch. Checked when a flow is saved (against its locators), again
 * right before every tap (against the element found on the real screen), and on every tap an
 * agent makes while it is still learning.
 */
const BLOCKED_TAP_PATTERNS: Record<MobileFlowKind, RegExp> = {
  read_metrics:
    /\b(?:posting|terbitkan|publish|unggah|upload|hapus|delete|remove|kirim|send|beli|checkout|bayar|pay|ikuti|follow|like|suka|simpan|save|keluar|log ?out|laporkan|report|blokir|block|edit|ubah|transfer|tarik saldo|withdraw|voucher|klaim|claim)\b/i,
  upload_post: UPLOAD_BLOCKED_TAPS,
  upload_photos: UPLOAD_BLOCKED_TAPS,
}

/** Splits `btn_likeVideo` into words so resource ids hit the same word-boundary rules as labels. */
function spacedWords(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ')
}

/** Returns the forbidden word, or null when this kind of flow may tap the control. */
export function findBlockedTapWord(kind: MobileFlowKind, ...values: readonly string[]): string | null {
  for (const value of values) {
    const hit = BLOCKED_TAP_PATTERNS[kind].exec(spacedWords(value))
    if (hit) return hit[0].toLowerCase()
  }
  return null
}

/** A resource id carries its package name; only the last segment describes the control. */
export function resourceIdName(identifier: string): string {
  return identifier.slice(identifier.lastIndexOf('/') + 1)
}

export const FLOW_KIND_LABELS: Record<MobileFlowKind, string> = {
  read_metrics: 'baca performa',
  upload_post: 'upload',
  upload_photos: 'upload foto',
}

type StepRule = (steps: readonly MobileFlowStep[], fail: (message: string, index?: number) => void) => void

const checkReadSteps: StepRule = (steps, fail) => {
  let postOpened = false
  let hasRequiredRead = false
  steps.forEach((step, index) => {
    const { action } = step
    if (action.do === 'open_post' || action.do === 'tap_post') {
      // Skipping the step that selects the post would read numbers from whatever is on screen.
      if (step.optional) fail('Langkah yang membuka postingan tidak boleh opsional', index)
      postOpened = true
    }
    if (action.do === 'open_app' || action.do === 'open_profile') postOpened = false
    if (step.each) fail('Pengulangan per produk hanya untuk alur upload', index)
    if (action.do === 'read') {
      if (!postOpened) {
        fail('Postingan harus dibuka dulu (open_post atau tap_post) sebelum membaca angka', index)
      }
      if (!step.optional) hasRequiredRead = true
    }
  })
  if (!hasRequiredRead) fail('Minimal satu angka wajib dibaca (langkah read tanpa optional)')
}

const checkUploadSteps =
  (pick: 'pick_media' | 'pick_photos', media: string): StepRule =>
  (steps, fail) => {
  const positions = (name: MobileFlowAction['do']) =>
    steps.flatMap((step, index) => (step.action.do === name ? [index] : []))
  const required: [MobileFlowAction['do'], string][] = [
    [pick, `memilih ${media} (${pick})`],
    ['type_caption', 'mengisi caption (type_caption)'],
    ['publish', 'menunjuk tombol Posting (publish)'],
  ]
  for (const [name, label] of required) {
    const found = positions(name)
    if (found.length !== 1) fail(`Harus ada tepat satu langkah untuk ${label}`)
    for (const index of found) {
      if (steps[index].optional) fail(`Langkah ${label} tidak boleh opsional`, index)
      if (steps[index].each) fail(`Langkah ${label} tidak boleh diulang per produk`, index)
    }
  }
  const [picked] = positions(pick)
  const [caption] = positions('type_caption')
  if (picked !== undefined && caption !== undefined && caption < picked) {
    fail(`${media === 'foto' ? 'Foto' : 'Video'} harus dipilih sebelum caption diisi`, caption)
  }
  const [publish] = positions('publish')
  if (publish !== undefined && publish !== steps.length - 1) {
    fail('Tombol Posting harus menjadi langkah terakhir', publish)
  }

  const repeated = steps.flatMap((step, index) => (step.each ? [index] : []))
  if (repeated.length > 0 && repeated[repeated.length - 1] - repeated[0] !== repeated.length - 1) {
    fail('Langkah yang diulang per produk harus berurutan', repeated[0])
  }
  for (const index of [...positions('type_product'), ...positions('tap_product')]) {
    if (!steps[index].each) fail('Langkah produk harus ditandai each: "product"', index)
    if (steps[index].optional) fail('Langkah produk tidak boleh opsional', index)
  }
  if (repeated.length > 0 && positions('tap_product').length !== 1) {
    fail('Bagian yang diulang per produk harus memilih produknya sekali (tap_product)', repeated[0])
  }
}

const STEP_RULES: Record<MobileFlowKind, StepRule> = {
  read_metrics: checkReadSteps,
  upload_post: checkUploadSteps('pick_media', 'video'),
  upload_photos: checkUploadSteps('pick_photos', 'foto'),
}

function stepsSchemaFor(kind: MobileFlowKind) {
  return z
    .array(mobileFlowStepSchema)
    .min(2)
    .max(MAX_FLOW_STEPS)
    .superRefine((steps, ctx) => {
      const fail = (message: string, index?: number) =>
        ctx.addIssue({ code: 'custom', ...(index === undefined ? {} : { path: [index] }), message })
      const seen = new Set<string>()
      steps.forEach((step, index) => {
        if (seen.has(step.id)) fail(`Id langkah "${step.id}" dipakai dua kali`, index)
        seen.add(step.id)
        const { action } = step
        if (!ALLOWED_ACTIONS[kind].includes(action.do)) {
          fail(`Aksi "${action.do}" tidak dipakai di alur ${FLOW_KIND_LABELS[kind]}`, index)
        }
        if (action.do === 'tap' || action.do === 'close_popup' || action.do === 'tap_product') {
          const blocked = findBlockedTapWord(
            kind,
            ...(action.target ?? []).map((pattern) => resourceIdName(pattern.replace(/^(?:re|id|exact):/, ''))),
          )
          if (blocked) fail(`Alur ${FLOW_KIND_LABELS[kind]} tidak boleh menekan tombol "${blocked}"`, index)
        }
      })
      STEP_RULES[kind](steps, fail)
    })
}

export const mobileFlowStepsSchemas: Record<MobileFlowKind, ReturnType<typeof stepsSchemaFor>> = {
  read_metrics: stepsSchemaFor('read_metrics'),
  upload_post: stepsSchemaFor('upload_post'),
  upload_photos: stepsSchemaFor('upload_photos'),
}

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

/** What an upload flow puts into the app. Always resolved by the server from one Content. */
export const mobileFlowUploadSchema = z.strictObject({
  contentId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  contentCode: z.string().max(100).nullable(),
  /** Only when an account is linked. Practice runs on whichever account is signed in (ADR-0106). */
  accountId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
  expectedUsername: z.string().min(1).max(120).optional(),
  caption: z.string().max(10_000),
  productNames: z.array(z.string().max(250)).max(50),
})

export type MobileFlowUpload = z.infer<typeof mobileFlowUploadSchema>

/**
 * What to type in Shopee's product search. Several shops can sell a product under the same name,
 * so the brand goes along unless the name already has it.
 */
export function shopeeSearchName(product: { brand: string; name: string }): string {
  const brand = product.brand.trim()
  const name = product.name.trim()
  const hasBrand = !brand || name.toLowerCase().includes(brand.toLowerCase())
  return (hasBrand ? name : `${brand} ${name}`).slice(0, 250)
}

/** Whether these steps put everything this platform needs in the app. */
export function canFlowUpload(platform: string, steps: readonly MobileFlowStep[]): boolean {
  return !flowNeedsProducts(platform) || steps.some((step) => step.action.do === 'tap_product')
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

const claimedRunBase = {
  runId: runIdSchema,
  platform: CALIBRATION_PLATFORM_SCHEMA,
  deviceName: z.string().min(1).max(120),
  deviceSerial: serialSchema,
  claimToken: claimTokenSchema,
}

export const claimedReadRunSchema = z.strictObject({
  ...claimedRunBase,
  kind: z.literal('read_metrics'),
  mode: z.enum(['test', 'live']),
  steps: mobileFlowStepsSchemas.read_metrics,
  post: mobileFlowPostSchema,
})

/** A rehearsal: every step is replayed on the phone, but nothing is ever published. */
export const claimedUploadTestSchema = z.strictObject({
  ...claimedRunBase,
  kind: z.literal('upload_post'),
  mode: z.literal('test'),
  steps: mobileFlowStepsSchemas.upload_post,
  upload: mobileFlowUploadSchema,
})

export const claimedPhotoTestSchema = claimedUploadTestSchema.extend({
  kind: z.literal('upload_photos'),
  steps: mobileFlowStepsSchemas.upload_photos,
})

export const claimedFlowRunSchema = z.discriminatedUnion('kind', [
  claimedReadRunSchema,
  claimedUploadTestSchema,
  claimedPhotoTestSchema,
])

export type ClaimedReadRun = z.infer<typeof claimedReadRunSchema>
export type ClaimedUploadTest = z.infer<typeof claimedUploadTestSchema> | z.infer<typeof claimedPhotoTestSchema>
export type ClaimedFlowRun = z.infer<typeof claimedFlowRunSchema>

/** Copies an example video to the phone, so an agent has something to practise with. */
export const flowPreparationSchema = z.strictObject({
  runId: runIdSchema,
  deviceSerial: serialSchema,
  claimToken: claimTokenSchema,
})
export type FlowPreparation = z.infer<typeof flowPreparationSchema>

/** Example video of a calibration that ended; the connector takes it off the phone again. */
export const flowCleanupSchema = z.strictObject({ runId: runIdSchema, deviceSerial: serialSchema })
export type FlowCleanup = z.infer<typeof flowCleanupSchema>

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

export const MAX_FAILURE_SCREEN = 12_000

/** Starts the note of a step that waits until somebody answers a question on the phone. */
export const WAITING_FOR_PERSON = 'Menunggu jawaban di layar HP:'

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
  /** Readable list of what was on the screen when a step no longer matched. */
  failureScreen: z.string().max(MAX_FAILURE_SCREEN).optional(),
  failureScreenshotBase64: z.string().min(16).max(7_000_000).optional(),
  failureScreenshotMimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
})

export const completeFlowPreparationRequestSchema = z.strictObject({
  action: z.literal('complete_flow_preparation'),
  runId: runIdSchema,
  deviceSerial: serialSchema,
  claimToken: claimTokenSchema,
  ok: z.boolean(),
  message: z.string().max(300).optional(),
})

/** Asked once per claimed upload job; no answer means the built-in steps are used. */
export const getUploadFlowRequestSchema = z.strictObject({
  action: z.literal('get_upload_flow'),
  stageId: runIdSchema,
  deviceSerial: serialSchema,
  claimToken: claimTokenSchema,
})

export type CompleteFlowPreparationInput = Omit<z.infer<typeof completeFlowPreparationRequestSchema>, 'action'>
export type GetUploadFlowInput = Omit<z.infer<typeof getUploadFlowRequestSchema>, 'action'>
export type ReportFlowStepInput = Omit<z.infer<typeof reportFlowStepRequestSchema>, 'action'>
export type CompleteFlowRunInput = Omit<z.infer<typeof completeFlowRunRequestSchema>, 'action'>

export const pollDueFlowRunsResponseSchema = z.strictObject({
  runs: z.array(claimedFlowRunSchema).max(16),
  preparations: z.array(flowPreparationSchema).max(16),
  cleanups: z.array(flowCleanupSchema).max(32),
})
export type DueFlowWork = z.infer<typeof pollDueFlowRunsResponseSchema>

export const uploadFlowSchema = z.strictObject({
  runId: runIdSchema,
  claimToken: claimTokenSchema,
  steps: z.union([mobileFlowStepsSchemas.upload_post, mobileFlowStepsSchemas.upload_photos]),
})
export type ActiveUploadFlow = z.infer<typeof uploadFlowSchema>
export const getUploadFlowResponseSchema = z.strictObject({ flow: uploadFlowSchema.nullable() })

export const flowAcknowledgedResponseSchema = z.strictObject({ ok: z.literal(true) })
