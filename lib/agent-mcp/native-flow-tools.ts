import 'server-only'
import { setTimeout as wait } from 'node:timers/promises'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { and, eq, or } from 'drizzle-orm'
import { z } from 'zod'
import type { DbConnection } from '@/db'
import { agentDelegationDevices, mobileFlowRuns, workspaceDevices } from '@/db/schema'
import { CALIBRATION_PLATFORM_SCHEMA } from '@/connector/protocol/mobile-calibration'
import {
  FLOW_METRICS,
  FLOW_STEP_STATUSES,
  MAX_FLOW_STEPS,
  MOBILE_FLOW_TARGETS,
  mobileFlowActionSchema,
  mobileFlowKindSchema,
  mobileFlowStepSchema,
  WAITING_FOR_PERSON,
  type MobileFlowKind,
} from '@/connector/protocol/mobile-flow'
import { ALBUM_TOKEN, PRACTICE_ALBUM } from '@/connector/protocol/mobile-upload-media'
import {
  describePhoneConflict,
  getFlowRun,
  listDeviceFlows,
  reportLearningStep,
  saveCalibratedFlow,
  startFlowCalibration,
  tryFlow,
} from '@/lib/mobile-flows'
import { getPhoto } from '@/lib/r2'
import { WorkspaceInputError, WorkspaceNotFoundError } from '@/lib/workspaces/errors'
import type { NativeLocalToolHandler } from './native-server'

const FLOW_AGENT = 'Claude'

const deviceSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/)
const runIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const targetShape = {
  device: deviceSchema,
  platform: CALIBRATION_PLATFORM_SCHEMA,
  kind: mobileFlowKindSchema,
}
const getSchema = z.strictObject({ device: deviceSchema })
const startSchema = z.strictObject(targetShape)
const reportSchema = z.strictObject({
  runId: runIdSchema,
  stepId: mobileFlowStepSchema.shape.id.optional(),
  title: mobileFlowStepSchema.shape.title.optional(),
  status: z.enum(FLOW_STEP_STATUSES).optional(),
  message: z.string().trim().max(300).optional(),
  giveUp: z.boolean().optional(),
})
const trySchema = z.strictObject({
  ...targetShape,
  fix: z.array(mobileFlowStepSchema.extend({ after: mobileFlowStepSchema.shape.id.optional() })).max(MAX_FLOW_STEPS).optional(),
  remove: z.array(mobileFlowStepSchema.shape.id).max(MAX_FLOW_STEPS).optional(),
  note: z.string().trim().max(300).optional(),
})
const resultSchema = z.strictObject({ runId: runIdSchema })
/** Shorter than the minute after which some MCP clients give up on a tool call. */
const RESULT_WAIT_MS = 45_000
const RESULT_POLL_MS = 2_000

const saveSchema = z.strictObject({
  runId: runIdSchema,
  steps: z.unknown(),
  note: z.string().trim().max(300).optional(),
})

const DEVICE_PROPERTY = {
  type: 'string',
  description: 'Android serial as used by the mobile_* tools, or the device ID from the command the user pasted.',
}
const LOCATOR_PROPERTY = {
  type: 'array',
  minItems: 1,
  maxItems: 6,
  items: { type: 'string', minLength: 1, maxLength: 120 },
  description:
    'Alternatives tried in order: plain text ("tayangan"), resource ID ("com.shopee.id:id/tv_view"), "exact:Tayangan", or safe regex "re:...".',
}

const STEP_PROPERTY = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Short lowercase slug, stable across versions, e.g. "baca-tayangan".' },
    title: { type: 'string', description: 'Plain Indonesian shown to the user, e.g. "Baca jumlah tayangan".' },
    optional: { type: 'boolean', description: 'True when the flow may continue without this step.' },
    each: {
      type: 'string',
      enum: ['product'],
      description: 'Mark neighbouring upload steps with this to repeat them together, once per product.',
    },
    action: {
      type: 'object',
      description:
        [
          'One allowed action.',
          'Every kind: tap {target, unlessSelected?} (unlessSelected skips a switch that is already on) | wait_for {target, timeoutMs?} | wait {ms} | scroll {direction: "up"|"down", times?} where down reveals content further below | back | close_popup {target?}.',
          'read_metrics: open_app | open_post (opens the post link) | open_profile | tap_post (taps the tile whose text contains the caption) | read {metric, target, number?} where number says where the figure sits relative to the matched element: self (default), above, below, left, right.',
          'upload_photos: pick_photos {target, firstPicked?} (presses every photo of our own album in the right order, and refuses when the screen shows any other number of photos; target is what to press on one tile, such as its selection circle, and every tile must match it; firstPicked is true when the app already picked the newest one by itself) | type_caption | publish.',
          'upload_post: pick_media {target?} (the video that was just copied) | type_caption {target} | type_product {target} (types the product name in a search field and submits) | tap_product {target?} (target is the add button; the one closest to the matching product title is pressed) | publish {target}, always last, only says where the publish button is and never presses it.',
        ].join(' '),
      properties: {
        do: {
          type: 'string',
          enum: mobileFlowActionSchema.options.map((option) => option.shape.do.value),
        },
        target: LOCATOR_PROPERTY,
        timeoutMs: { type: 'integer', minimum: 1000, maximum: 20_000 },
        ms: { type: 'integer', minimum: 300, maximum: 10_000 },
        direction: { type: 'string', enum: ['up', 'down'] },
        times: { type: 'integer', minimum: 1, maximum: 5 },
        metric: { type: 'string', enum: [...FLOW_METRICS] },
        number: { type: 'string', enum: ['self', 'above', 'below', 'left', 'right'] },
        firstPicked: { type: 'boolean' },
        unlessSelected: { type: 'boolean' },
      },
      required: ['do'],
      additionalProperties: false,
    },
  },
  required: ['id', 'title', 'action'],
  additionalProperties: false,
}

/** What makes a step work on the next phone too, whatever its brand, size, language or app version. */
const TARGET_RULE =
  'Write targets that also fit other phones: the resource ID first, then the exact label in Indonesian and in English. TikTok renames its IDs with every app version, so always add the label or the control type (edittext) there. Never rely on position, brand or screen size.'

const PLATFORM_PROPERTY = {
  type: 'string',
  enum: [...new Set(MOBILE_FLOW_TARGETS.map((target) => target.platform))],
}
const KIND_PROPERTY = {
  type: 'string',
  enum: [...new Set(MOBILE_FLOW_TARGETS.map((target) => target.kind))],
  description:
    'What the flow does. upload_post fills in a video post up to the publish button. upload_photos does the same for one photo or a carousel, on TikTok and Instagram. read_metrics reads views and engagement of a published post.',
}

export const NATIVE_FLOW_TOOL_DEFINITIONS: readonly Tool[] = [
  {
    name: 'livou_try_phone_flow',
    description:
      'START HERE to calibrate or repair a phone. The office connector replays the best known steps on the phone by itself, up to the publish button, and never publishes. That takes about two minutes and usually needs nothing else, also on a phone model nobody used before. Do not touch the phone meanwhile; follow it with livou_get_phone_try. After a failure call this again with only the corrected steps in fix.',
    inputSchema: {
      type: 'object',
      properties: {
        device: DEVICE_PROPERTY,
        platform: PLATFORM_PROPERTY,
        kind: KIND_PROPERTY,
        fix: {
          type: 'array',
          maxItems: MAX_FLOW_STEPS,
          items: {
            ...STEP_PROPERTY,
            properties: {
              ...STEP_PROPERTY.properties,
              after: { type: 'string', description: 'Only for a new step: id of the step it follows.' },
            },
          },
          description:
            'Only the steps that change. The same id replaces a step. A new id goes after the step named in after, or else right before the step that failed, for example to close a popup. Send every correction you already know at once.',
        },
        remove: { type: 'array', items: { type: 'string' }, description: 'Ids of steps this phone does not have.' },
        note: { type: 'string', maxLength: 300, description: 'Short Indonesian note on what changed.' },
      },
      required: ['device', 'platform', 'kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'livou_get_phone_try',
    description:
      'Wait for a try (up to 45 seconds per call) and get its result: every step, and after a failure the step that stopped, the list of controls that were on the screen, and a picture. Enough to repair the step without touching the phone. Call again while status is queued or running.',
    inputSchema: {
      type: 'object',
      properties: { runId: { type: 'string' } },
      required: ['runId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'livou_get_phone_flows',
    description:
      'Read the stored flows of one phone: versions, which one is live, the step that broke, and the progress or result of the latest calibration or test. Poll this after livou_save_phone_flow until the test run is passed or failed.',
    inputSchema: {
      type: 'object',
      properties: { device: DEVICE_PROPERTY },
      required: ['device'],
      additionalProperties: false,
    },
  },
  {
    name: 'livou_start_phone_flow',
    description:
      'Explore one phone by hand. Only when livou_try_phone_flow failed and its screen list does not show how to go on. Returns a runId, the steps to start from, the step that broke if any, and a sample to work with. The user follows this session live on the website.',
    inputSchema: {
      type: 'object',
      properties: { device: DEVICE_PROPERTY, platform: PLATFORM_PROPERTY, kind: KIND_PROPERTY },
      required: ['device', 'platform', 'kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'livou_report_phone_flow_step',
    description:
      'Tell the user which step you are on. Call it with status "running" before trying a step on the phone and with "ok" or "failed" right after. Stop touching the phone when the answer contains pausePhone. Set giveUp with a message to end the session without saving.',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        stepId: { type: 'string', description: 'Step id; a new id adds a step to the list.' },
        title: { type: 'string', description: 'Plain Indonesian title, required for a new step.' },
        status: { type: 'string', enum: [...FLOW_STEP_STATUSES] },
        message: { type: 'string', maxLength: 300, description: 'Short Indonesian note on what you saw.' },
        giveUp: { type: 'boolean' },
      },
      required: ['runId'],
      additionalProperties: false,
    },
  },
  {
    name: 'livou_save_phone_flow',
    description:
      'Save the steps you verified as a new version and queue its first test. The office connector then replays them on the phone without any AI. A saved version is not used for scheduled work until the test passes and the user switches it on at the website.',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        steps: { type: 'array', minItems: 2, maxItems: MAX_FLOW_STEPS, items: STEP_PROPERTY },
        note: { type: 'string', maxLength: 300, description: 'Short Indonesian note on what changed.' },
      },
      required: ['runId', 'steps'],
      additionalProperties: false,
    },
  },
]

/** Each phone command takes several seconds, so the fewest commands win. */
const COMMON_RULES = [
  'Explore only the step that stopped. Get there quickly with the known steps, find its control, then hand it to livou_try_phone_flow as fix; the connector replays everything else.',
  'Phone commands are slow. Read each new screen once with mobile_list_elements_on_screen and take a screenshot only when that list is not enough.',
  'Report every step with livou_report_phone_flow_step so the user can follow along; write titles and messages in plain Indonesian.',
  'Try each step on the phone with the mobile_* tools and read the screen with mobile_list_elements_on_screen before writing its target.',
  'When brokenStep is set, walk the earlier steps again, repair that step, and keep the steps that still work unchanged.',
  TARGET_RULE,
  'After livou_save_phone_flow, wait for the test through livou_get_phone_flows. If it fails, start again from the failed step.',
]

const uploadRules = (...extra: readonly string[]): readonly string[] => [
  `The media lies in an album of its own, first slide first. It is named after the account that posts, or ${PRACTICE_ALBUM} while exploring by hand. Open that album before picking; everything else in the gallery is private. In a step write the name as ${ALBUM_TOKEN}, as in "exact:${ALBUM_TOKEN}"; the connector fills it in.`,
  'First wait until livou_get_phone_flows shows run.mediaReady = true for this run: the connector is copying the example to the gallery.',
  'The connector always opens the app freshly before step one. Practice runs on whichever account is signed in; none has to be linked. Begin every attempt the same way: mobile_terminate_app, then mobile_launch_app.',
  ...COMMON_RULES,
  'Use the caption and product names of sampleUpload while practising. The saved steps never contain them; real uploads fill in their own.',
  'Stop in front of the publish button. Describe it in the last step with publish and never press it; such taps are refused.',
  'The caption must still be visible on the last screen, so close the keyboard and any sheet before the publish step.',
  'When you are done, leave the app without saving a draft.',
  ...extra,
]

const CALIBRATION_RULES: Record<MobileFlowKind, readonly string[]> = {
  read_metrics: [
    ...COMMON_RULES,
    'Only navigate and read. Never like, follow, comment, edit, buy, or change settings; such taps are refused.',
    'Compare every number you read with what the screen shows before saving.',
  ],
  upload_photos: uploadRules(
    'Turn on selecting several photos before pick_photos. Check on the last screen that all of them are there and in that order.',
  ),
  upload_post: uploadRules(),
}

type FlowRunResult = Awaited<ReturnType<typeof getFlowRun>>

/** What the phone is asking its owner right now, if anything. */
const askedOnPhone = (run: FlowRunResult): string | null =>
  (run.status === 'running' &&
    run.steps.find((step) => step.status === 'running' && step.message?.startsWith(WAITING_FOR_PERSON))?.message) ||
  null

/** The one thing to do next, so the agent does not have to work it out. */
function nextStep(run: FlowRunResult): string {
  if (askedOnPhone(run)) {
    return 'The phone asks its owner for a permission. Never answer it yourself. Tell the user now what it asks and to answer on the phone within two minutes; the try then continues by itself. Then call livou_get_phone_try again.'
  }
  if (run.status === 'queued' || run.status === 'running') return 'Still working. Call livou_get_phone_try again; do not touch the phone.'
  if (run.status === 'passed') {
    return 'Done. Ask the user to check the last screen on the website under Account > Devices > this phone, then press "Pakai versi ini". Do not touch the phone.'
  }
  if (run.status === 'stalled') return 'The office PC did not pick this up. Ask the user to check that the PC is on and the phone is connected, then try again.'
  if (!run.failedStep || !run.failureScreen) {
    return 'The steps are not to blame: the phone, the app or the account stopped this. Tell the user what message says. Try again without changes once that is solved.'
  }
  if (run.sameStepFailures >= 2) {
    return `This step stopped ${run.sameStepFailures} times in a row, so stop guessing and look. Call livou_start_phone_flow, walk the known steps by hand up to the one before it, and read the screen right after that one. A page may be lying over the right screen: see what BACK reveals. Then send one fix. ${TARGET_RULE}`
  }
  return `Repair only failedStep. Find its control in screen, then call livou_try_phone_flow with that one step in fix, or with a new step that closes whatever is in the way. ${TARGET_RULE}`
}

async function readPicture(key: string): Promise<{ data: string; mimeType: string } | null> {
  try {
    const photo = await getPhoto(key)
    return photo && { data: Buffer.from(photo.bytes).toString('base64'), mimeType: photo.contentType }
  } catch {
    return null
  }
}

function toolResult(
  payload: Record<string, unknown>,
  isError = false,
  picture: { data: string; mimeType: string } | null = null,
): CallToolResult {
  return {
    ...(isError ? { isError: true } : {}),
    content: [
      { type: 'text', text: JSON.stringify(payload) },
      ...(picture ? [{ type: 'image' as const, ...picture }] : []),
    ],
    structuredContent: payload,
  }
}

export interface FlowToolPrincipal {
  delegationId: string
}

/** Lets the customer's own agent teach a phone flow and show its progress on the website. */
export function createNativeFlowMcpTools<Principal extends FlowToolPrincipal>(options: {
  appDb: DbConnection
  workspaceId: string
  /** Test seams. */
  resultWaitMs?: number
  readPicture?: typeof readPicture
}): NativeLocalToolHandler<Principal> {
  const { appDb: db, workspaceId } = options

  /** Only phones the user delegated to this agent, by Android serial or by the ID the website shows. */
  async function requireDelegatedPhone(principal: Principal, reference: string) {
    const rows = await db
      .select({ device: workspaceDevices })
      .from(workspaceDevices)
      .innerJoin(
        agentDelegationDevices,
        and(
          eq(agentDelegationDevices.workspaceId, workspaceDevices.workspaceId),
          eq(agentDelegationDevices.deviceId, workspaceDevices.id),
          eq(agentDelegationDevices.delegationId, principal.delegationId),
        ),
      )
      .where(
        and(
          eq(workspaceDevices.workspaceId, workspaceId),
          or(eq(workspaceDevices.serial, reference), eq(workspaceDevices.id, reference)),
        ),
      )
    if (rows.length !== 1) throw new WorkspaceNotFoundError('HP ini tidak termasuk izin agent')
    return rows[0].device
  }

  /** The phone behind a session, checked against this agent's grant before anything is written. */
  async function requireDelegatedRun(principal: Principal, runId: string) {
    const [row] = await db
      .select({ deviceId: mobileFlowRuns.deviceId })
      .from(mobileFlowRuns)
      .where(and(eq(mobileFlowRuns.workspaceId, workspaceId), eq(mobileFlowRuns.id, runId)))
      .limit(1)
    if (!row) throw new WorkspaceNotFoundError('Sesi kalibrasi tidak ditemukan')
    return requireDelegatedPhone(principal, row.deviceId)
  }

  /** Holds the answer back until something is decided, so the agent does not keep asking. */
  async function awaitRun(principal: Principal, runId: string, signal: AbortSignal): Promise<CallToolResult> {
    await requireDelegatedRun(principal, runId)
    const deadline = Date.now() + (options.resultWaitMs ?? RESULT_WAIT_MS)
    let run = await getFlowRun(db, workspaceId, runId)
    // A question that comes up meanwhile is told at once: a person has to answer it.
    const known = askedOnPhone(run)
    while (
      (run.status === 'queued' || run.status === 'running') &&
      Date.now() < deadline &&
      (askedOnPhone(run) ?? known) === known
    ) {
      await wait(RESULT_POLL_MS, undefined, { signal })
      run = await getFlowRun(db, workspaceId, runId)
    }
    const finished = run.status !== 'queued' && run.status !== 'running'
    return toolResult(
      {
        status: run.status,
        message: run.message,
        steps: run.steps.map(({ id, status, message }) => ({ id, status, ...(message ? { message } : {}) })),
        ...(run.status === 'failed' && run.failedStep ? { failedStep: run.failedStep, screen: run.failureScreen } : {}),
        ...(run.metrics && Object.keys(run.metrics).length > 0 ? { metrics: run.metrics } : {}),
        next: nextStep(run),
      },
      false,
      finished && run.screenshotKey ? await (options.readPicture ?? readPicture)(run.screenshotKey) : null,
    )
  }

  async function run(name: string, args: Record<string, unknown>, principal: Principal) {
    if (name === 'livou_try_phone_flow') {
      const { device: reference, platform, kind, fix = [], remove = [], note } = trySchema.parse(args)
      const device = await requireDelegatedPhone(principal, reference)
      const started = await tryFlow(
        db,
        { workspaceId, deviceId: device.id, platform, kind },
        { actor: FLOW_AGENT, note, ...(fix.length + remove.length > 0 ? { fix: { steps: fix, remove } } : {}) },
      )
      return { ok: true, ...started, next: 'Call livou_get_phone_try with this runId. Do not touch the phone.' }
    }
    if (name === 'livou_get_phone_flows') {
      const device = await requireDelegatedPhone(principal, getSchema.parse(args).device)
      return { flows: await listDeviceFlows(db, workspaceId, device.id) }
    }
    if (name === 'livou_start_phone_flow') {
      const input = startSchema.parse(args)
      const device = await requireDelegatedPhone(principal, input.device)
      const started = await startFlowCalibration(
        db,
        { workspaceId, deviceId: device.id, platform: input.platform, kind: input.kind },
        FLOW_AGENT,
      )
      return {
        ...started,
        phone: { name: device.name, mobileToolDevice: device.serial },
        rules: CALIBRATION_RULES[input.kind],
      }
    }
    if (name === 'livou_report_phone_flow_step') {
      const input = reportSchema.parse(args)
      if (input.giveUp && !input.message) {
        throw new WorkspaceInputError('Tulis alasannya di message saat berhenti')
      }
      if (!input.giveUp && (!input.stepId || !input.status)) {
        throw new WorkspaceInputError('stepId dan status wajib diisi')
      }
      const device = await requireDelegatedRun(principal, input.runId)
      await reportLearningStep(db, workspaceId, {
        runId: input.runId,
        ...(input.stepId && input.status
          ? { step: { id: input.stepId, title: input.title, status: input.status, message: input.message } }
          : {}),
        ...(input.giveUp ? { stop: input.message } : {}),
      })
      const pausePhone = await describePhoneConflict(db, device)
      return { ok: true, ...(pausePhone ? { pausePhone } : {}) }
    }
    if (name === 'livou_save_phone_flow') {
      const input = saveSchema.parse(args)
      await requireDelegatedRun(principal, input.runId)
      const saved = await saveCalibratedFlow(db, workspaceId, {
        runId: input.runId,
        steps: input.steps,
        note: input.note,
        actor: FLOW_AGENT,
      })
      return {
        ok: true,
        ...saved,
        next: 'The connector picks up the test within about 15 seconds. Check livou_get_phone_flows for the result.',
      }
    }
    return null
  }

  return {
    definitions: NATIVE_FLOW_TOOL_DEFINITIONS,
    async call(name, args, principal, signal) {
      try {
        if (name === 'livou_get_phone_try') return await awaitRun(principal, resultSchema.parse(args).runId, signal)
        const payload = await run(name, args, principal)
        return payload === null ? null : toolResult(payload)
      } catch (error) {
        const message =
          error instanceof z.ZodError
            ? error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; ')
            : error instanceof Error
              ? error.message
              : 'Kalibrasi alur gagal'
        return toolResult({ ok: false, error: message }, true)
      }
    },
  }
}

/** Serves several companion tool sets from one endpoint. */
export function combineNativeLocalTools<Principal>(
  ...handlers: readonly NativeLocalToolHandler<Principal>[]
): NativeLocalToolHandler<Principal> {
  return {
    definitions: handlers.flatMap((handler) => handler.definitions),
    async call(name, args, principal, signal) {
      for (const handler of handlers) {
        const result = await handler.call(name, args, principal, signal)
        if (result) return result
      }
      return null
    },
  }
}
