import 'server-only'
import { and, eq, gte } from 'drizzle-orm'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { DbConnection } from '@/db'
import { mobileFlowRuns, workspaceDevices } from '@/db/schema'
import {
  extractResultText,
  findPublishButton,
  parseScreenElements,
  type ScreenElement,
} from '@/connector/core/mobile-platform-uploader'
import { findBlockedTapWord, isUploadKind, resourceIdName, type MobileFlowKind } from '@/connector/protocol/mobile-flow'
import type { MobileMcpPlatform } from '@/lib/device-slot-types'
import { LEARNING_IDLE_MS } from '@/lib/mobile-flows'

/** Every native tool that presses something at a point on the screen. */
const TAP_TOOLS = new Set([
  'mobile_click_on_screen_at_coordinates',
  'mobile_double_tap_on_screen',
  'mobile_long_press_on_screen_at_coordinates',
])

export type ScreenReader = () => Promise<CallToolResult>

/** Returns why a tool call must not reach the phone, or null to let it through. */
export type NativeToolGuard = (
  name: string,
  args: Record<string, unknown>,
  readScreen: ScreenReader,
) => Promise<string | null>

function contains(element: ScreenElement, x: number, y: number): boolean {
  if (element.x === undefined || element.y === undefined) return false
  // `x` and `y` are the element's centre.
  return (
    Math.abs(x - element.x) <= (element.width ?? 0) / 2 && Math.abs(y - element.y) <= (element.height ?? 0) / 2
  )
}

const area = (element: ScreenElement) => (element.width ?? 0) * (element.height ?? 0)

/** The controls a tap would reach. Page-sized containers say nothing about what gets pressed. */
export function elementsUnderTap(
  elements: readonly ScreenElement[],
  args: Record<string, unknown>,
): ScreenElement[] {
  if (typeof args.ref === 'string' && args.ref) return elements.filter((element) => element.ref === args.ref)
  const x = Number(args.x)
  const y = Number(args.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return []
  const largest = Math.max(0, ...elements.map(area))
  return elements.filter((element) => contains(element, x, y) && area(element) <= largest / 4)
}

/**
 * While an agent is learning a flow, a tap on Posting (or any other control with consequences)
 * is refused here, on the server. The agent is told not to press it; this makes sure (ADR-0098).
 */
export function createLearningTapGuard(options: { appDb: DbConnection; workspaceId: string }): NativeToolGuard {
  return async (name, args, readScreen) => {
    if (!TAP_TOOLS.has(name) || typeof args.device !== 'string') return null
    const [lesson] = await options.appDb
      .select({ kind: mobileFlowRuns.kind, platform: mobileFlowRuns.platform })
      .from(mobileFlowRuns)
      .innerJoin(
        workspaceDevices,
        and(
          eq(workspaceDevices.id, mobileFlowRuns.deviceId),
          eq(workspaceDevices.workspaceId, mobileFlowRuns.workspaceId),
        ),
      )
      .where(
        and(
          eq(mobileFlowRuns.workspaceId, options.workspaceId),
          eq(workspaceDevices.serial, args.device),
          eq(mobileFlowRuns.mode, 'learn'),
          eq(mobileFlowRuns.status, 'running'),
          gte(mobileFlowRuns.updatedAt, new Date(Date.now() - LEARNING_IDLE_MS).toISOString()),
        ),
      )
      .limit(1)
    if (!lesson) return null

    const screen = await readScreen()
    if (screen.isError) return 'The screen could not be read, so this tap was not sent. Try again.'
    const elements = parseScreenElements(extractResultText(screen))
    const kind = lesson.kind as MobileFlowKind
    const publishButton =
      isUploadKind(kind) ? findPublishButton(elements, lesson.platform as MobileMcpPlatform) : null
    for (const element of elementsUnderTap(elements, args)) {
      const blocked = findBlockedTapWord(kind, element.text, element.label, resourceIdName(element.identifier))
      if (blocked || element === publishButton) {
        return `This tap was not sent: it would press "${blocked ?? element.text}". Calibration never publishes or changes anything. Describe that button in the last step instead.`
      }
    }
    return null
  }
}
