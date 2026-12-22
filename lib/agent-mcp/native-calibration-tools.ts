import 'server-only'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { DbConnection } from '@/db'
import { CALIBRATION_PLATFORMS, CALIBRATION_ROLES } from '@/connector/protocol/mobile-calibration'
import {
  diagnoseScreenWithCalibration,
  getMobileCalibrationOverview,
  resetMobileCalibrationPlatform,
  updateMobileCalibrationPlatform,
} from '@/lib/mobile-calibration-server'
import type { NativeLocalToolHandler } from './native-server'

const ROLES_SCHEMA_PROPERTIES = Object.fromEntries(
  CALIBRATION_ROLES.map((role) => [
    role,
    {
      type: 'array',
      maxItems: 12,
      items: { type: 'string', minLength: 1, maxLength: 120 },
      description:
        'Plain button text ("buat video"), Android resource ID ("com.shopee.id:id/btn_record"), exact match ("exact:Buat Video"), or safe regex ("re:\\\\b(buat|rekam)\\\\b").',
    },
  ]),
)

export const NATIVE_CALIBRATION_TOOL_DEFINITIONS: readonly Tool[] = [
  {
    name: 'livou_get_mobile_calibration',
    description:
      'Read current live dynamic UI selector overrides for TikTok, Shopee, Instagram, and Facebook plus the last 10 failed/uncertain mobile upload logs so you know what needs calibrating without redeploying the website.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'livou_diagnose_mobile_screen',
    description:
      'Dry-run test a raw `mobile_list_elements_on_screen` screen dump against current server calibration plus optional `candidateRoles` overrides (without saving) to verify matched button roles, active profile handle, and views metrics.',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: [...CALIBRATION_PLATFORMS],
          description: 'Target social platform being inspected on the Android phone.',
        },
        elementsText: {
          type: 'string',
          description: 'Raw text or JSON output from `mobile_list_elements_on_screen`.',
        },
        candidateRoles: {
          type: 'object',
          properties: ROLES_SCHEMA_PROPERTIES,
          additionalProperties: false,
          description: 'Optional candidate role overrides to dry-run test before saving.',
        },
        mode: {
          type: 'string',
          enum: ['merge', 'replace'],
          description: 'Default "merge" prepends candidate patterns before existing overrides.',
        },
      },
      required: ['platform', 'elementsText'],
      additionalProperties: false,
    },
  },
  {
    name: 'livou_update_mobile_calibration',
    description:
      'Save validated selector overrides or Android package names for a platform directly to the live Affiliate LivouGroup server database. Takes effect immediately on all office Windows Connectors on their next poll (zero redeploy, zero restart).',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: [...CALIBRATION_PLATFORMS],
        },
        mode: {
          type: 'string',
          enum: ['merge', 'replace'],
          description: 'Default "merge" keeps existing overrides and prepends new ones; "replace" overwrites that platform.',
        },
        packageNames: {
          type: 'array',
          maxItems: 6,
          items: { type: 'string' },
          description: 'Optional priority Android package names (e.g. ["com.shopee.id"]).',
        },
        roles: {
          type: 'object',
          properties: ROLES_SCHEMA_PROPERTIES,
          additionalProperties: false,
          description: 'Selector patterns keyed by role (create, gallery, next, caption, publish, profileTab, profileHandle, viewsMetric, etc.).',
        },
        behavior: {
          type: 'object',
          additionalProperties: false,
          description: 'Optional live upload timing & tap behavior overrides (applied on next connector poll without redeploying).',
          properties: {
            publishTapMode: {
              type: 'string',
              enum: ['coordinate', 'short_press', 'ref'],
              description: 'How to tap the final Publish/Posting button: standard coordinate tap, short-press touch (durationMs), or accessibility ref click.',
            },
            publishTapDurationMs: {
              type: 'integer',
              minimum: 40,
              maximum: 500,
              description: 'Touch duration in ms when publishTapMode is "short_press" (default 80ms).',
            },
            postPublishWaitMs: {
              type: 'integer',
              minimum: 1000,
              maximum: 15000,
              description: 'Initial confirmation wait in ms after tapping Publish/Posting.',
            },
            postPublishRecheckWaitMs: {
              type: 'integer',
              minimum: 500,
              maximum: 10000,
              description: 'Follow-up recheck wait in ms if the publish button is still visible.',
            },
            captionBlurBeforePublish: {
              type: 'boolean',
              description: 'Whether to tap a neutral title-bar spot after typing caption to dismiss focus before publishing.',
            },
            dumpUiRecoverySwipe: {
              type: 'boolean',
              description: 'Whether to swipe up on transient UIAutomator dump timeouts (e.g. busy Shopee Live feed).',
            },
          },
        },
        notes: {
          type: 'string',
          maxLength: 500,
          description: 'Short explanation of what UI change was calibrated (e.g. "Shopee v3.45 video button id").',
        },
        triggerAccountCheck: {
          type: 'boolean',
          description: 'Set true to immediately queue an automatic account detection pass on connected phones.',
        },
        deviceId: {
          type: 'string',
          description: 'Optional specific workspace device ID when triggerAccountCheck is true.',
        },
      },
      required: ['platform'],
      additionalProperties: false,
    },
  },
  {
    name: 'livou_reset_mobile_calibration',
    description:
      'Reset custom calibration overrides for one platform, one specific role, or "all" back to built-in code defaults immediately without redeploying.',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: [...CALIBRATION_PLATFORMS, 'all'],
        },
        role: {
          type: 'string',
          enum: [...CALIBRATION_ROLES],
          description: 'Optional single role to reset within the selected platform.',
        },
      },
      required: ['platform'],
      additionalProperties: false,
    },
  },
]

function jsonToolResult(payload: Record<string, unknown>, isError = false): CallToolResult {
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  }
}

export function createNativeCalibrationMcpTools<Principal>(options: {
  appDb: DbConnection
  workspaceId: string
}): NativeLocalToolHandler<Principal> {
  return {
    definitions: NATIVE_CALIBRATION_TOOL_DEFINITIONS,
    async call(name, args) {
      try {
        if (name === 'livou_get_mobile_calibration') {
          const overview = await getMobileCalibrationOverview(options.appDb, options.workspaceId)
          return jsonToolResult(overview as unknown as Record<string, unknown>)
        }
        if (name === 'livou_diagnose_mobile_screen') {
          const diagnosis = await diagnoseScreenWithCalibration(options.appDb, args)
          return jsonToolResult(diagnosis as unknown as Record<string, unknown>)
        }
        if (name === 'livou_update_mobile_calibration') {
          const updated = await updateMobileCalibrationPlatform(
            options.appDb,
            {
              ...args,
              updatedBy: 'agent:livou-mobile-mcp',
            },
            { workspaceId: options.workspaceId },
          )
          return jsonToolResult(updated as unknown as Record<string, unknown>)
        }
        if (name === 'livou_reset_mobile_calibration') {
          const reset = await resetMobileCalibrationPlatform(options.appDb, args)
          return jsonToolResult(reset as unknown as Record<string, unknown>)
        }
        return null
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Gagal menjalankan kalibrasi mobile'
        return jsonToolResult({ ok: false, error: message }, true)
      }
    },
  }
}
