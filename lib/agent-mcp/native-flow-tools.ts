import 'server-only'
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
  type MobileFlowKind,
} from '@/connector/protocol/mobile-flow'
import {
  describePhoneConflict,
  listDeviceFlows,
  reportLearningStep,
  saveCalibratedFlow,
  startFlowCalibration,
} from '@/lib/mobile-flows'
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
          'Every kind: tap {target} | wait_for {target, timeoutMs?} | wait {ms} | scroll {direction: "up"|"down", times?} where down reveals content further below | back | close_popup {target?}.',
          'read_metrics: open_app | open_post (opens the post link) | open_profile | tap_post (taps the tile whose text contains the caption) | read {metric, target, number?} where number says where the figure sits relative to the matched element: self (default), above, below, left, right.',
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
      },
      required: ['do'],
      additionalProperties: false,
    },
  },
  required: ['id', 'title', 'action'],
  additionalProperties: false,
}

const PLATFORM_PROPERTY = {
  type: 'string',
  enum: [...new Set(MOBILE_FLOW_TARGETS.map((target) => target.platform))],
}
const KIND_PROPERTY = {
  type: 'string',
  enum: [...new Set(MOBILE_FLOW_TARGETS.map((target) => target.kind))],
  description:
    'What the flow does. upload_post fills in a video post up to the publish button. read_metrics reads views and engagement of a published post.',
}

export const NATIVE_FLOW_TOOL_DEFINITIONS: readonly Tool[] = [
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
      'Start calibrating (or recalibrating) a flow on one phone. Returns a runId, the steps to start from, the step that broke if any, and a sample to work with. The user follows this session live on the website.',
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

const COMMON_RULES = [
  'Report every step with livou_report_phone_flow_step so the user can follow along; write titles and messages in plain Indonesian.',
  'Try each step on the phone with the mobile_* tools and read the screen with mobile_list_elements_on_screen before writing its target.',
  'When brokenStep is set, walk the earlier steps again, repair that step, and keep the steps that still work unchanged.',
  'Prefer resource IDs or exact labels over loose words, and give two or three alternatives when the label could differ.',
  'After livou_save_phone_flow, wait for the test through livou_get_phone_flows. If it fails, start again from the failed step.',
]

const CALIBRATION_RULES: Record<MobileFlowKind, readonly string[]> = {
  read_metrics: [
    ...COMMON_RULES,
    'Only navigate and read. Never like, follow, comment, edit, buy, or change settings; such taps are refused.',
    'Compare every number you read with what the screen shows before saving.',
  ],
  upload_post: [
    'First wait until livou_get_phone_flows shows run.mediaReady = true for this run: the connector is copying the example video to the gallery.',
    'The connector always opens the app freshly on the right account before step one. Begin every attempt the same way: mobile_terminate_app, then mobile_launch_app.',
    ...COMMON_RULES,
    'Use the caption and product names of sampleUpload while practising. The saved steps never contain them; real uploads fill in their own.',
    'Stop in front of the publish button. Describe it in the last step with publish and never press it; such taps are refused.',
    'The caption must still be visible on the last screen, so close the keyboard and any sheet before the publish step.',
    'When you are done, leave the app without saving a draft.',
  ],
}

function toolResult(payload: Record<string, unknown>, isError = false): CallToolResult {
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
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

  async function run(name: string, args: Record<string, unknown>, principal: Principal) {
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
    async call(name, args, principal) {
      try {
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
