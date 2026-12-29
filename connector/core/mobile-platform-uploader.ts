import { execFile } from 'node:child_process'
import path from 'node:path'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  compileRoleOverrideMatchers,
  compileRoleOverridePatterns,
  type CalibrationPlatform,
  type CalibrationRole,
  type CompiledCalibrationMatcher,
  type MobileCalibrationConfig,
  type PlatformCalibrationBehavior,
} from '../protocol/mobile-calibration'
import type {
  ClaimedDeviceAccountCheck,
  ClaimedMetricsSyncItem,
  ClaimedMobileUploadJob,
  DevicePlatformCheckResult,
  SyncedPostMetrics,
} from '../protocol/mobile-upload-jobs'
import { flowNeedsProducts, uploadKindFor, type MobileFlowStep } from '../protocol/mobile-flow'
import type { FlowStepListener, MobileFlowOutcome } from './mobile-flow-engine'
import type { StagedJobMedia } from './mobile-media-transfer'
import type { AuthorizeNativeMobileCall } from './mobile-mcp-native'

const DEVICE_SERIAL_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/

/** Ordered Android package candidates per platform (Indonesia SEA + Global variants). */
export const PLATFORM_PACKAGE_CANDIDATES: Record<
  ClaimedMobileUploadJob['platform'],
  readonly string[]
> = {
  tiktok: ['com.ss.android.ugc.trill', 'com.zhiliaoapp.musically'],
  instagram: ['com.instagram.android'],
  facebook: ['com.facebook.katana', 'com.facebook.lite'],
  shopee: ['com.shopee.id'],
}

export interface SerializedMobileToolSource {
  callTool(
    name: string,
    input: Record<string, unknown>,
    authorize: AuthorizeNativeMobileCall,
    signal?: AbortSignal,
  ): Promise<CallToolResult>
}

export interface SharedNativeMcpSource extends SerializedMobileToolSource {
  connect?(signal?: AbortSignal): Promise<void>
  listTools?(authorize: () => Promise<void>, signal?: AbortSignal): Promise<Tool[]>
  close?(): Promise<void>
}

/**
 * Shared FIFO async queue wrapping a single `NativeMobileMcp` instance so the
 * remote native-control runner (`/api/internal-native`) and the co-hosted
 * multi-HP auto-upload scheduler (`/api/internal-mobile-upload/jobs`) can share
 * one MCP stdio child process without ever colliding on `NativeMobileMcp`'s `busy` guard.
 */
export function createSharedNativeMcp<T extends SharedNativeMcpSource>(raw: T): T {
  let tail: Promise<void> = Promise.resolve()

  const enqueue = async <R>(task: () => Promise<R>, signal?: AbortSignal): Promise<R> => {
    signal?.throwIfAborted()
    const previous = tail
    let release!: () => void
    tail = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous.catch(() => {})
    try {
      signal?.throwIfAborted()
      return await task()
    } finally {
      release()
    }
  }

  return {
    ...(raw.connect ? { connect: (signal?: AbortSignal) => raw.connect!(signal) } : {}),
    ...(raw.close ? { close: () => raw.close!() } : {}),
    ...(raw.listTools
      ? {
          listTools: (authorize: () => Promise<void>, signal?: AbortSignal) =>
            enqueue(() => raw.listTools!(authorize, signal), signal),
        }
      : {}),
    callTool: (
      name: string,
      input: Record<string, unknown>,
      authorize: AuthorizeNativeMobileCall,
      signal?: AbortSignal,
    ) => enqueue(() => raw.callTool(name, input, authorize, signal), signal),
  } as T
}

export type MobileToolInvoker = (
  serial: string,
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<CallToolResult>

export const MAX_FAILURE_SCREENSHOT_BYTES = 5 * 1024 * 1024

export type FailureScreenshotMime = 'image/png' | 'image/jpeg' | 'image/webp'

export interface CapturedFailureScreenshot {
  base64: string
  mimeType: FailureScreenshotMime
}

export interface PlatformSelfCommentOutcome {
  status: 'posted' | 'failed' | 'uncertain'
  commentUrl?: string
  commentedAt?: string
  failureCode?: string
  failureMessage?: string
  failureScreenshot?: CapturedFailureScreenshot
}

export type PlatformUploadResult =
  | {
      outcome: 'published'
      publishedUrl: string
      publishedAt?: string
      cartAttached?: boolean
      commentOutcome?: PlatformSelfCommentOutcome
    }
  | {
      outcome: 'failed' | 'uncertain'
      failureCode: string
      failureMessage: string
      failureScreenshot?: CapturedFailureScreenshot
    }

/** Detect supported image format strictly from magic bytes (never trusting raw headers). */
export function detectScreenshotMimeFromBytes(bytes: Uint8Array): FailureScreenshotMime | null {
  if (bytes.byteLength >= 8) {
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    if (isPng) return 'image/png'
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

function extractRawScreenshotBase64(result: CallToolResult): string | null {
  if (!Array.isArray(result.content)) return null
  for (const item of result.content) {
    if (item.type === 'image' && typeof item.data === 'string' && item.data.trim().length > 0) {
      return item.data.trim()
    }
  }
  for (const item of result.content) {
    if (item.type !== 'text' || typeof item.text !== 'string') continue
    const trimmed = item.text.trim()
    if (!trimmed) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>
        const candidate = record.data ?? record.screenshot ?? record.image
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          return candidate.trim()
        }
      }
    } catch {
      // Ignore non-JSON text responses.
    }
  }
  return null
}

/**
 * Best-effort capture of the Android phone's current screen when an upload fails
 * or reaches an uncertain outcome. Always uses a short independent timeout and
 * never throws so it cannot hide the underlying failure reason.
 */
export async function captureMobileFailureScreenshot(
  invokeTool: MobileToolInvoker,
  serial: string,
): Promise<CapturedFailureScreenshot | undefined> {
  try {
    const result = await invokeTool(
      serial,
      'mobile_take_screenshot',
      { maxSize: 1280 },
      AbortSignal.timeout(8_000),
    )
    if (result.isError) return undefined
    const raw = extractRawScreenshotBase64(result)
    if (!raw) return undefined
    const cleaned = raw.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '')
    if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) return undefined
    const bytes = Buffer.from(cleaned, 'base64')
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FAILURE_SCREENSHOT_BYTES) return undefined
    const mimeType = detectScreenshotMimeFromBytes(bytes)
    if (!mimeType) return undefined
    return { base64: bytes.toString('base64'), mimeType }
  } catch {
    return undefined
  }
}

/**
 * Isolated failure screenshot capture via `adb -s <serial> exec-out screencap -p`.
 * Runs in a bounded per-device child process so a stalled phone never contends with or
 * aborts the shared `NativeMobileMcp` stdio transport used by other concurrent phones.
 */
export async function captureAdbFailureScreenshot(
  adbExecutable: string,
  serial: string,
  options?: {
    timeoutMs?: number
    signal?: AbortSignal
    execImpl?: typeof execFile
  },
): Promise<CapturedFailureScreenshot | undefined> {
  try {
    if (!adbExecutable || !path.isAbsolute(adbExecutable)) return undefined
    if (!DEVICE_SERIAL_PATTERN.test(serial) || serial.startsWith('-')) return undefined
    const execImpl = options?.execImpl ?? execFile
    const bytes = await new Promise<Buffer>((resolve, reject) => {
      execImpl(
        adbExecutable,
        ['-s', serial, 'exec-out', 'screencap', '-p'],
        {
          shell: false,
          windowsHide: true,
          encoding: 'buffer',
          timeout: options?.timeoutMs ?? 8_000,
          maxBuffer: MAX_FAILURE_SCREENSHOT_BYTES + 64 * 1024,
          signal: options?.signal,
        },
        (error, stdout) => {
          if (error) {
            reject(error)
            return
          }
          resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout))
        },
      )
    })
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FAILURE_SCREENSHOT_BYTES) return undefined
    const mimeType = detectScreenshotMimeFromBytes(bytes)
    if (!mimeType) return undefined
    return { base64: bytes.toString('base64'), mimeType }
  } catch {
    return undefined
  }
}

/** A stored upload flow to use instead of the built-in steps (ADR-0098). */
export interface UploadFlowSession {
  steps: readonly MobileFlowStep[]
  /** Calibration test: replay everything, then leave the app without publishing. */
  rehearsal?: boolean
  onStep?: FlowStepListener
  /** Hears how the steps went, before anything is published. */
  onPrepared?: (outcome: MobileFlowOutcome) => void
}

export type UploadFlowPreparer = (
  job: ClaimedMobileUploadJob,
  /** In the order they have to appear in the post. */
  mediaFileNames: readonly string[],
  session: UploadFlowSession,
  signal?: AbortSignal,
) => Promise<{
  outcome: MobileFlowOutcome
  publishButton: ScreenElement | null
  findPublishButton: (elements: readonly ScreenElement[]) => ScreenElement | null
}>

export type MobilePlatformUploadDriver = (
  job: ClaimedMobileUploadJob,
  staged: StagedJobMedia,
  signal?: AbortSignal,
  flow?: UploadFlowSession,
) => Promise<PlatformUploadResult>

/**
 * FIFO async mutex around a single `NativeMobileMcp` stdio process.
 *
 * `NativeMobileMcp.callTool` enforces `if (this.busy) throw` on overlapping calls.
 * Wrapping it here lets 2–5 concurrent phone workers run media downloads, `adb push`,
 * UI delays, and cleanups in parallel while serializing the short MCP stdio RPCs cleanly.
 */
export function createSerializedMobileToolTransport(
  mcp: SerializedMobileToolSource,
): MobileToolInvoker {
  let tail: Promise<void> = Promise.resolve()

  return async (serial, toolName, args, signal) => {
    signal?.throwIfAborted()
    const isHostDiscovery = toolName === 'mobile_list_available_devices' && serial === ''
    if (!isHostDiscovery && (!DEVICE_SERIAL_PATTERN.test(serial) || serial.startsWith('-'))) {
      throw new Error('Invalid Android device serial for Mobile MCP call')
    }

    const previous = tail
    let release!: () => void
    tail = new Promise<void>((resolve) => {
      release = resolve
    })

    await previous.catch(() => {})
    try {
      signal?.throwIfAborted()
      const payload = isHostDiscovery ? { ...args } : { ...args, device: serial }
      return await mcp.callTool(
        toolName,
        payload,
        async () => {
          signal?.throwIfAborted()
        },
        signal,
      )
    } finally {
      release()
    }
  }
}

/**
 * Launching an app can report success while the phone stays on its home screen (seen on a Galaxy S22
 * with Shopee). Everything after it would then look for the app's buttons between the icons.
 */
export function confirmAppLaunches(invokeTool: MobileToolInvoker, waitMs = 1500): MobileToolInvoker {
  return async (serial, toolName, args, signal) => {
    const launched = await invokeTool(serial, toolName, args, signal)
    const packageName = typeof args.packageName === 'string' ? args.packageName : ''
    if (toolName !== 'mobile_launch_app' || launched.isError || !packageName) return launched
    for (let look = 0; look < 2; look += 1) {
      await delay(waitMs, signal)
      const front = await invokeTool(serial, 'mobile_get_foreground_app', {}, signal).catch(() => null)
      signal?.throwIfAborted()
      // Only the home screen proves that nothing opened; a login or permission page is the app's own doing.
      const text = front && !front.isError ? extractResultText(front) : ''
      if (!/launcher|\.home\b/i.test(text) || text.includes(packageName)) return launched
    }
    return invokeTool(serial, toolName, args, signal)
  }
}

/** Deterministic fallback profile URL when the Android app does not surface a direct post permalink. */
export function canonicalProfileUrl(
  platform: ClaimedMobileUploadJob['platform'],
  expectedUsername: string,
): string {
  const handle = expectedUsername.trim().replace(/^@+/, '').toLowerCase()
  switch (platform) {
    case 'tiktok':
      return `https://www.tiktok.com/@${handle}`
    case 'instagram':
      return `https://www.instagram.com/${handle}/`
    case 'facebook':
      return `https://www.facebook.com/${handle}`
    case 'shopee':
      return `https://shopee.co.id/${handle}`
  }
}

export interface ScreenElement {
  ref?: string
  text: string
  label: string
  identifier: string
  type: string
  x?: number
  y?: number
  width?: number
  height?: number
  disabled?: boolean
  selected?: boolean
  checked?: boolean
}

export function extractResultText(result: CallToolResult): string {
  if (!Array.isArray(result.content)) return ''
  return result.content
    .filter((item): item is { type: 'text'; text: string } => item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text)
    .join('\n')
}

export function parseInstalledPackages(rawText: string): Set<string> {
  const packages = new Set<string>()
  const trimmed = rawText.trim()
  if (!trimmed) return packages

  try {
    const parsed: unknown = JSON.parse(trimmed)
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && 'apps' in parsed && Array.isArray(parsed.apps)
        ? parsed.apps
        : []
    for (const item of list) {
      if (typeof item === 'string') {
        packages.add(item.trim())
      } else if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>
        const pkg = record.packageName ?? record.identifier ?? record.bundleId ?? record.id
        if (typeof pkg === 'string' && pkg.trim()) packages.add(pkg.trim())
      }
    }
    if (packages.size > 0) return packages
  } catch {
    // Fall back to line/token extraction for plain-text tool output.
  }

  const matches = trimmed.match(/[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}/gi) ?? []
  for (const match of matches) packages.add(match.toLowerCase())
  return packages
}

function parseCoordinates(record: Record<string, unknown>): {
  x?: number
  y?: number
  width?: number
  height?: number
} {
  const coords = record.coordinates
  if (coords && typeof coords === 'object') {
    const box = coords as Record<string, unknown>
    const x = typeof box.x === 'number' ? box.x : undefined
    const y = typeof box.y === 'number' ? box.y : undefined
    const width = typeof box.width === 'number' ? box.width : 0
    const height = typeof box.height === 'number' ? box.height : 0
    if (x !== undefined && y !== undefined) {
      return {
        x: Math.max(0, Math.round(x + width / 2)),
        y: Math.max(0, Math.round(y + height / 2)),
        width: width > 0 ? Math.round(width) : undefined,
        height: height > 0 ? Math.round(height) : undefined,
      }
    }
  }
  if (typeof record.x === 'number' && typeof record.y === 'number') {
    return { x: Math.max(0, Math.round(record.x)), y: Math.max(0, Math.round(record.y)) }
  }
  if (typeof record.bounds === 'string') {
    const match = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(record.bounds.trim())
    if (match) {
      const x1 = Number(match[1])
      const y1 = Number(match[2])
      const x2 = Number(match[3])
      const y2 = Number(match[4])
      return {
        x: Math.round((x1 + x2) / 2),
        y: Math.round((y1 + y2) / 2),
        width: Math.max(0, x2 - x1),
        height: Math.max(0, y2 - y1),
      }
    }
  }
  return {}
}

function parseJsonElementList(parsed: unknown): ScreenElement[] {
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? 'elements' in parsed && Array.isArray(parsed.elements)
        ? parsed.elements
        : 'nodes' in parsed && Array.isArray(parsed.nodes)
          ? parsed.nodes
          : []
      : []
  const elements: ScreenElement[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const { x, y, width, height } = parseCoordinates(record)
    const ref = typeof record.ref === 'string' && record.ref.trim() ? record.ref.trim() : undefined
    const disabled = record.enabled === false || record.disabled === true
    const selected = record.selected === true
    const checked = record.checked === true
    elements.push({
      ref,
      text: typeof record.text === 'string' ? record.text : '',
      label:
        typeof record.label === 'string'
          ? record.label
          : typeof record.contentDescription === 'string'
            ? record.contentDescription
            : typeof record.name === 'string'
              ? record.name
              : '',
      identifier:
        typeof record.identifier === 'string'
          ? record.identifier
          : typeof record.resourceId === 'string'
            ? record.resourceId
            : '',
      type: typeof record.type === 'string' ? record.type : '',
      x,
      y,
      width,
      height,
      ...(disabled ? { disabled: true } : {}),
      ...(selected ? { selected: true } : {}),
      ...(checked ? { checked: true } : {}),
    })
  }
  return elements
}

function readQuotedField(line: string, key: string): string {
  const pattern = new RegExp(`(?:^|\\s)${key}=("(?:\\\\.|[^"\\\\])*")`)
  const match = pattern.exec(line)
  if (!match?.[1]) return ''
  try {
    const parsed: unknown = JSON.parse(match[1])
    return typeof parsed === 'string' ? parsed : ''
  } catch {
    return ''
  }
}

function parseCompactTextElements(rawText: string): ScreenElement[] {
  const elements: ScreenElement[] = []
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('One element per line:')) continue
    const head = /^(?:(@[A-Za-z0-9_-]+)\s+)?([A-Za-z0-9_.$]+)(?:\s+(.*))?$/.exec(line)
    if (!head) continue
    const ref = head[1] || undefined
    const type = head[2] || ''
    const rest = head[3] ?? ''
    if (!ref && !rest.includes('at=')) continue

    const text = readQuotedField(rest, 'text')
    const label = readQuotedField(rest, 'label') || readQuotedField(rest, 'name') || readQuotedField(rest, 'value')
    const identifier = readQuotedField(rest, 'id')
    const atMatch = /(?:^|\s)at=(-?\d+),(-?\d+)(?=\s|$)/.exec(rest)
    const sizeMatch = /(?:^|\s)size=(\d+)x(\d+)(?=\s|$)/.exec(rest)
    const width = sizeMatch ? Number(sizeMatch[1]) : undefined
    const height = sizeMatch ? Number(sizeMatch[2]) : undefined
    const x =
      atMatch !== null
        ? Math.max(0, Math.round(Number(atMatch[1]) + (width ?? 0) / 2))
        : undefined
    const y =
      atMatch !== null
        ? Math.max(0, Math.round(Number(atMatch[2]) + (height ?? 0) / 2))
        : undefined
    const disabled = /(?:^|\s)disabled(?:\s|$)/.test(rest)

    elements.push({
      ref,
      text,
      label,
      identifier,
      type,
      x,
      y,
      width: width && width > 0 ? width : undefined,
      height: height && height > 0 ? height : undefined,
      ...(disabled ? { disabled: true } : {}),
    })
  }
  return elements
}

/**
 * Parse `mobile_list_elements_on_screen` output across all `@mobilenext/mobile-mcp@1.0.17` formats:
 * 1. Bare JSON array or `{ elements }` / `{ nodes }`
 * 2. Prefixed JSON (`"Found these elements on screen: [...]"`) from `formatElements(elements, 'json')`
 * 3. Compact one-line-per-element text (`@e1 Type text="..." id="..." at=x,y size=WxH`) from default `'text'` format
 */
export function parseScreenElements(rawText: string): ScreenElement[] {
  const trimmed = rawText.trim()
  if (!trimmed) return []

  try {
    return parseJsonElementList(JSON.parse(trimmed))
  } catch {
    // Fall through to prefixed JSON and compact text parsing.
  }

  const bracketIdx = trimmed.indexOf('[')
  if (bracketIdx !== -1 && (trimmed.startsWith('Found these elements') || bracketIdx < 80)) {
    try {
      const parsed: unknown = JSON.parse(trimmed.slice(bracketIdx))
      const list = parseJsonElementList(parsed)
      if (list.length > 0 || Array.isArray(parsed)) return list
    } catch {
      // Not valid prefixed JSON — fall through to compact text parser.
    }
  }

  return parseCompactTextElements(trimmed)
}

export function elementHaystack(element: ScreenElement): string {
  return `${element.text} ${element.label} ${element.identifier} ${element.type}`.toLowerCase()
}

export function isTappable(element: ScreenElement): boolean {
  if (element.disabled) return false
  return Boolean(element.ref || (element.x !== undefined && element.y !== undefined))
}

function findElement(elements: readonly ScreenElement[], patterns: readonly RegExp[]): ScreenElement | null {
  for (const pattern of patterns) {
    const match = elements.find((element) => isTappable(element) && pattern.test(elementHaystack(element)))
    if (match) return match
  }
  return null
}

export function matchesCompiledMatcher(element: ScreenElement, matcher: CompiledCalibrationMatcher): boolean {
  if (matcher.kind === 'exact') {
    return matcher.regex.test(element.text.trim()) || matcher.regex.test(element.label.trim())
  }
  if (matcher.kind === 'id') {
    return matcher.regex.test(element.identifier) || matcher.regex.test(elementHaystack(element))
  }
  return matcher.regex.test(elementHaystack(element))
}

function findCalibratedElement(
  elements: readonly ScreenElement[],
  platform: CalibrationPlatform,
  role: CalibrationRole,
  defaultPatterns: readonly RegExp[],
  calibration?: MobileCalibrationConfig,
): ScreenElement | null {
  const overrides = compileRoleOverrideMatchers(calibration, platform, role)
  for (const matcher of overrides) {
    const match = elements.find((element) => isTappable(element) && matchesCompiledMatcher(element, matcher))
    if (match) return match
  }
  return findElement(elements, defaultPatterns)
}

export function resolvePlatformPackages(
  platform: CalibrationPlatform,
  calibration?: MobileCalibrationConfig,
): readonly string[] {
  const overrides = calibration?.platforms?.[platform]?.packageNames ?? []
  if (overrides.length === 0) return PLATFORM_PACKAGE_CANDIDATES[platform]
  return [...new Set([...overrides, ...PLATFORM_PACKAGE_CANDIDATES[platform]])]
}

export function resolveRolePatterns(
  platform: CalibrationPlatform,
  role: CalibrationRole,
  defaultPatterns: readonly RegExp[],
  calibration?: MobileCalibrationConfig,
): readonly RegExp[] {
  const overrides = compileRoleOverridePatterns(calibration, platform, role)
  if (overrides.length === 0) return defaultPatterns
  return [...overrides, ...defaultPatterns]
}

export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function sanitizeErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : ''
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return fallback
  return clean.length > 480 ? `${clean.slice(0, 477)}...` : clean
}

const LOCK_SCREEN_ID_PATTERN =
  /(?:^com\.samsung\.android\.app\.aodservice:|^com\.android\.systemui:id\/keyguard_)/i
const SYSTEM_OVERLAY_PACKAGE_PATTERN =
  /^(?:android|com\.android\.systemui|com\.samsung\.android\.app\.aodservice|com\.sec\.android\.app\.launcher):/i
const STANDALONE_HANDLE_PATTERN = /^@([a-z0-9._-]{2,60})$/i
const ANDROID_RESOURCE_REF_PATTERN = /^@\d{6,}$/

/** Detect Samsung Always-On Display or Android Keyguard lockscreen blocking the foreground app. */
export function detectScreenLocked(elements: readonly ScreenElement[]): boolean {
  const hasLockNode = elements.some((element) => LOCK_SCREEN_ID_PATTERN.test(element.identifier))
  if (!hasLockNode) return false
  const hasTargetAppNode = elements.some(
    (element) =>
      element.identifier.includes(':id/') && !SYSTEM_OVERLAY_PACKAGE_PATTERN.test(element.identifier),
  )
  return !hasTargetAppNode
}

/**
 * Only Android's own bars came back, nothing of the app. Seen on a real phone while Shopee played a
 * live stream: the read "succeeds", yet it says nothing about what is on screen.
 */
export function isAppScreenUnread(elements: readonly ScreenElement[]): boolean {
  const identifiers = elements.map((element) => element.identifier).filter(Boolean)
  return (
    identifiers.length > 0 &&
    identifiers.every((identifier) => identifier.startsWith('com.android.systemui:')) &&
    !detectScreenLocked(elements)
  )
}

const STANDALONE_LOGIN_CTA_PATTERN =
  /^(?:log\s*in|sign\s*in|log\s*in\s+to\s+\w+|sign\s*in\s+to\s+\w+|log\s*in\s*(?:or|\/)\s*sign\s*up|sign\s*up|create(?:\s+new)?\s+account|masuk|daftar|masuk\s*(?:\/|atau)\s*daftar|buat\s+akun(?:\s+baru)?|login\s+sekarang|masuk\s+sekarang)(?:[.!])?$/i

const LOGIN_WALL_PROMPT_PATTERN =
  /\b(?:log\s*in\s+to\s+(?:continue|tiktok|instagram|facebook|shopee|your\s+account)|sign\s*in\s+to\s+continue|masuk\s+ke\s+akun|silakan\s+masuk|log\s*in\s+or\s+sign\s*up|masuk\s*\/\s*daftar)\b/i

export const TRANSIENT_UI_DUMP_ERROR_PATTERN =
  /(?:failed to dump ui|failed to get view|no xml content|no ui hierarchy|could not obtain view hierarchy)/i

function detectLoginWall(elements: readonly ScreenElement[], createPatterns: readonly RegExp[]): boolean {
  if (detectScreenLocked(elements)) return false
  if (findElement(elements, createPatterns)) return false
  return elements.some((element) => {
    const text = element.text.trim()
    const label = element.label.trim()
    if (text && STANDALONE_LOGIN_CTA_PATTERN.test(text)) return true
    if (label && STANDALONE_LOGIN_CTA_PATTERN.test(label)) return true
    const combined = `${text} ${label}`.trim()
    return combined.length > 0 && combined.length <= 120 && LOGIN_WALL_PROMPT_PATTERN.test(combined)
  })
}

/** True when the platform app is asking for a login instead of showing its normal screens. */
export function isPlatformLoginWall(
  elements: readonly ScreenElement[],
  platform: CalibrationPlatform,
  calibration?: MobileCalibrationConfig,
): boolean {
  return detectLoginWall(
    elements,
    resolveRolePatterns(platform, 'create', CREATE_PATTERNS[platform], calibration),
  )
}

function detectAccountMismatch(
  elements: readonly ScreenElement[],
  expectedUsername: string,
): string | null {
  const expected = expectedUsername.trim().replace(/^@+/, '').toLowerCase()
  if (!expected) return null

  const isTikTokHomeFeed =
    elements.some((el) => /com\.ss\.android\.ugc\.trill:id\/osa\b/i.test(el.identifier)) &&
    elements.some((el) =>
      /^(?:for\s+you|following|untuk\s+anda|mengikuti)$/i.test(el.text.trim() || el.label.trim()),
    )

  const accountScoped = elements.filter(
    (element) =>
      !(isTikTokHomeFeed && /:id\/(?:title|user_avatar|j3_)\b/i.test(element.identifier)) &&
      (/(?:account|profile|username|akun|switch_account|account_name|profile_handle|unique_id|nickname|user_id|handle|:id\/title\b|:id\/taw\b)/i.test(
        `${element.identifier} ${element.type} ${element.label}`,
      ) ||
        (!isTikTokHomeFeed &&
          /(?:button|textview)/i.test(element.type) &&
          STANDALONE_HANDLE_PATTERN.test(element.text.trim()) &&
          !ANDROID_RESOURCE_REF_PATTERN.test(element.text.trim()))),
  )
  const handles = new Set<string>()
  for (const element of accountScoped) {
    const matches = `${element.text} ${element.label}`.match(/@([a-z0-9._-]{2,60})/gi) ?? []
    for (const raw of matches) {
      if (ANDROID_RESOURCE_REF_PATTERN.test(raw)) continue
      handles.add(raw.slice(1).toLowerCase())
    }
  }
  if (handles.size === 0 || handles.has(expected)) return null
  return [...handles][0] ?? null
}

/** Shopee writes the username without "@" and only on its own profile page. */
function extractShopeeProfileHandle(
  elements: readonly ScreenElement[],
  calibration?: MobileCalibrationConfig,
): string | null {
  const calibrated = compileRoleOverrideMatchers(calibration, 'shopee', 'profileHandle')
  const label =
    elements.find((element) => calibrated.some((matcher) => matchesCompiledMatcher(element, matcher))) ??
    elements.find((element) => /\blabelUserName\b/.test(element.identifier))
  return label?.text.trim().replace(/^@+/, '').toLowerCase() || null
}

const INSTAGRAM_PROFILE_TITLE_PATTERN = /com\.instagram\.android:id\/action_bar_title\b/i

function extractInstagramTitleHandle(elements: readonly ScreenElement[]): string | null {
  // Other screens reuse the title node for words such as "Reels", so require the profile page.
  const onProfile = elements.some(
    (el) =>
      /profile_header|profile_tab_icon_view/i.test(el.identifier) && !/row_feed/i.test(el.identifier),
  )
  if (!onProfile) return null
  const title = elements.find((el) => INSTAGRAM_PROFILE_TITLE_PATTERN.test(el.identifier))
  const candidate = (title?.text.trim() || title?.label.trim() || '').replace(/^@/, '').toLowerCase()
  return /^[a-z0-9._]{2,30}$/.test(candidate) && candidate !== 'instagram' ? candidate : null
}

const PLATFORM_URL_PATTERNS: Record<ClaimedMobileUploadJob['platform'], RegExp> = {
  tiktok: /https?:\/\/(?:[\w-]+\.)?(?:tiktok\.com|tiktokv\.com)\/\S+/i,
  instagram: /https?:\/\/(?:[\w-]+\.)?instagram\.com\/\S+/i,
  facebook: /https?:\/\/(?:[\w-]+\.)?(?:facebook\.com|fb\.watch|fb\.com)\/\S+/i,
  shopee: /https?:\/\/(?:[\w-]+\.)?(?:shopee\.co\.id|shopee\.id|shp\.ee)\/\S+/i,
}

export function extractUrlFromText(
  text: string | null | undefined,
  platform: ClaimedMobileUploadJob['platform'],
): string | null {
  if (!text) return null
  const hit = PLATFORM_URL_PATTERNS[platform].exec(text)
  return hit?.[0] ? hit[0].replace(/[),.;'"<>]+$/, '') : null
}

function extractPublishedUrl(
  elements: readonly ScreenElement[],
  platform: ClaimedMobileUploadJob['platform'],
): string | null {
  for (const element of elements) {
    const hit = extractUrlFromText(`${element.text} ${element.label}`, platform)
    if (hit) return hit
  }
  return null
}

const CREATE_PATTERNS: Record<ClaimedMobileUploadJob['platform'], readonly RegExp[]> = {
  tiktok: [/com\.ss\.android\.ugc\.trill:id\/osa\b/, /\b(create|upload|post|buat|unggah)\b/, /\bcreate_post\b/, /(?:^|\s)\+(?:\s|$)/],
  instagram: [
    /com\.instagram\.android:id\/action_bar_left_button\b/,
    /\b(create\s+a\s+reel|create|new post|reel|buat|postingan baru)\b/,
    /\bcreation_tab\b/,
    /(?:^|\s)\+(?:\s|$)/,
  ],
  facebook: [/\b(what'?s on your mind|apa yang anda pikirkan|create post|buat postingan|reel|create)\b/],
  shopee: [
    /\bclick\s+top\s+right\s+create\s+icon\b/,
    /\btab_bar_button_video_and_live\b/,
    /\b(live\s*&\s*video|buat\s+video|shopee\s+video)\b/,
    /^\s*create\s*$/i,
  ],
}

const STORY_CREATE_EXCLUDE_PATTERN = /\b(buat\s+story|create\s+story|buat\s+cerita|buat\s+catatan)\b/i

const GALLERY_ENTRY_PATTERNS: readonly RegExp[] = [
  /com\.shopee\.id:id\/(?:ll_gallery_entrance|tv_gallery_entrance)\b/,
  /\b(upload|unggah|gallery|galeri|album|livouupload|photo\/video|foto\/video|foto\s+atau\s+video|photo\s+or\s+video)\b/,
]

const NEXT_PATTERNS: readonly RegExp[] = [
  /com\.shopee\.id:id\/(?:tv_pick_top_next|tv_compress)\b/,
  /com\.ss\.android\.ugc\.trill:id\/(?:q5b|q5i|q5k)\b/,
  /com\.instagram\.android:id\/clips_right_action_button\b/,
  /\b(next|berikutnya|lanjutkan|lanjut|selanjutnya|continue|done|selesai)\b/,
]

const CAPTION_PATTERNS: readonly RegExp[] = [
  /com\.shopee\.id\.dfpluginshopee16:id\/et_caption\b/,
  /com\.ss\.android\.ugc\.trill:id\/hhq\b/,
  /com\.instagram\.android:id\/caption_input_text_view\b/,
  /\b(caption|description|deskripsi|keterangan|write a caption|tulis keterangan|tambahkan deskripsi|apa yang anda pikirkan|what'?s on your mind|caption_input|desc_editor|post_desc|edittext)\b/,
  /:id\/desc\b/,
]

function isTikTokHomeFeedScreen(elements: readonly ScreenElement[]): boolean {
  return (
    elements.some((el) => /com\.ss\.android\.ugc\.trill:id\/osa\b/i.test(el.identifier)) &&
    elements.some((el) =>
      /^(?:for\s+you|following|untuk\s+anda|mengikuti)$/i.test(el.text.trim() || el.label.trim()),
    )
  )
}

const EXPLICIT_CAPTION_ID_PATTERN =
  /(?:et_caption|com\.ss\.android\.ugc\.trill:id\/hhq|caption_input_text_view|caption_input|desc_editor|post_desc)/i

function findCaptionField(
  elements: readonly ScreenElement[],
  platform: ClaimedMobileUploadJob['platform'],
  calibration?: MobileCalibrationConfig,
): ScreenElement | null {
  if (platform === 'tiktok' && isTikTokHomeFeedScreen(elements)) {
    return null
  }
  const candidates = elements.filter((element) => {
    const haystack = elementHaystack(element)
    if (/(?:description\s+ideas|ide\s+deskripsi)/i.test(haystack)) return false
    if (/:id\/desc\b/i.test(element.identifier) && !/edittext/i.test(element.type)) return false
    if (
      /(?:imageview|button)/i.test(element.type) &&
      !EXPLICIT_CAPTION_ID_PATTERN.test(element.identifier)
    ) {
      return false
    }
    return true
  })
  return findCalibratedElement(candidates, platform, 'caption', CAPTION_PATTERNS, calibration)
}

const PUBLISH_PATTERNS: readonly RegExp[] = [
  /com\.shopee\.id\.dfpluginshopee16:id\/btn_post\b/,
  /com\.ss\.android\.ugc\.trill:id\/tr0\b/,
  /com\.instagram\.android:id\/share_button\b/,
  /\b(publish|terbitkan|posting|unggah sekarang|bagikan sekarang|post now|share now|post|share|bagikan|kirim)\b/,
]

const TIKTOK_PUBLISH_PATTERNS: readonly RegExp[] = [
  /com\.ss\.android\.ugc\.trill:id\/tr0\b/,
  /\b(publish|terbitkan|posting|unggah sekarang|post now|post)\b/,
]

const INSTAGRAM_PUBLISH_PATTERNS: readonly RegExp[] = [
  /com\.instagram\.android:id\/share_button\b/,
  /\b(publish|terbitkan|posting|bagikan sekarang|share now|share|bagikan)\b/,
]

const SHOPEE_PUBLISH_PATTERNS: readonly RegExp[] = [
  /com\.shopee\.id\.dfpluginshopee16:id\/btn_post\b/,
  /\b(publish|terbitkan|posting|unggah sekarang|post now|post)\b/,
]

function defaultPublishPatterns(platform: ClaimedMobileUploadJob['platform']): readonly RegExp[] {
  if (platform === 'instagram') return INSTAGRAM_PUBLISH_PATTERNS
  if (platform === 'tiktok') return TIKTOK_PUBLISH_PATTERNS
  if (platform === 'shopee') return SHOPEE_PUBLISH_PATTERNS
  return PUBLISH_PATTERNS
}

export function findPublishButton(
  elements: readonly ScreenElement[],
  platform: ClaimedMobileUploadJob['platform'],
  calibration?: MobileCalibrationConfig,
): ScreenElement | null {
  if (
    platform === 'instagram' &&
    elements.some((el) =>
      /com\.instagram\.android:id\/(?:feed_tab|clips_tab|profile_tab|search_tab|clips_viewer_view_pager)\b/i.test(
        el.identifier,
      ),
    ) &&
    !elements.some((el) =>
      /com\.instagram\.android:id\/(?:share_button|caption_input_text_view)\b/i.test(el.identifier),
    )
  ) {
    return null
  }
  if (
    platform === 'tiktok' &&
    elements.some((el) =>
      /com\.ss\.android\.ugc\.trill:id\/(?:p29|q5b|q5i|q5k)\b/i.test(el.identifier),
    ) &&
    !elements.some((el) => /com\.ss\.android\.ugc\.trill:id\/tr0\b/i.test(el.identifier))
  ) {
    return null
  }
  if (
    platform === 'shopee' &&
    elements.some((el) =>
      /com\.shopee\.id:(?:id\/sp_bottom_tab_layout|id\/homepage_main_recycler)|com\.shopee\.id\.dfpluginshopee7:/i.test(
        el.identifier,
      ),
    ) &&
    !elements.some((el) =>
      /com\.shopee\.id\.dfpluginshopee16:id\/(?:btn_post|et_caption)\b/i.test(el.identifier),
    )
  ) {
    return null
  }
  const candidates = elements.filter(
    (element) =>
      !/cam_dest_|tab_bar_button_|save_draft|drafts_box|row_feed_button_share|direct_share|clips_ufi|ufi_|feed_tab|clips_tab|profile_tab|search_tab|creation_tab|com\.ss\.android\.ugc\.trill:id\/(?:yn3|wid|gfl)/i.test(
        element.identifier,
      ) && !/tab_bar_button_/i.test(element.label),
  )
  return findCalibratedElement(
    candidates,
    platform,
    'publish',
    defaultPublishPatterns(platform),
    calibration,
  )
}

const IN_PROGRESS_UPLOAD_PATTERN =
  /\b(sharing\s+to\s+reels?|sharing\.\.\.|posting\.\.\.|uploading|sedang\s+mengunggah|membagikan\s+ke\s+reels?|sedang\s+membagikan|finishing\s+up)\b/i

const SUCCESS_PATTERNS: readonly RegExp[] = [
  /\b(posted|published|uploaded|berhasil|terunggah|dibagikan|uploading|sedang\s+mengunggah|your\s+post\s+is\s+live|sharing\s+to\s+reels?|sharing\.\.\.|posting\.\.\.|membagikan\s+ke\s+reels?|sedang\s+membagikan|finishing\s+up)\b/,
]

const UPLOAD_ERROR_PATTERNS: readonly RegExp[] = [
  /\b(failed to post|upload failed|gagal mengunggah|gagal memposting|couldn'?t post|try again|coba lagi)\b/,
]

const APP_CRASH_ID_PATTERN = /^android:id\/(?:aerr_close|aerr_wait|aerr_restart|aerr_report)\b/i

const APP_CRASH_TEXT_PATTERN =
  /\b(?:keeps\s+stopping|has\s+stopped|isn['’]t\s+responding|not\s+responding|terus\s+berhenti|telah\s+berhenti|tidak\s+menanggapi|close\s+app|tutup\s+aplikasi)\b/i

const SYSTEM_OR_LAUNCHER_PACKAGE_PATTERN =
  /^(?:android|com\.android\.systemui|com\.samsung\.android\.app\.aodservice|com\.sec\.android\.app\.launcher|com\.google\.android\.apps\.nexuslauncher|com\.miui\.home|com\.oppo\.launcher|com\.huawei\.android\.launcher|com\.vivo\.launcher|com\.transsion\.hilauncher|com\.android\.launcher\d*):/i

const POST_PUBLISH_ERROR_DIALOG_ID_PATTERN =
  /(?:^android:id\/(?:alertTitle|parentPanel|buttonPanel)\b|(?:alert_dialog|error_dialog|dialog_error|warning_dialog|ban_dialog|verify_dialog|captcha))/i

const POST_PUBLISH_ERROR_DIALOG_TEXT_PATTERN =
  /\b(?:something\s+went\s+wrong|an\s+error\s+occurred|terjadi\s+kesalahan|network\s+error|no\s+internet|tidak\s+ada\s+koneksi|koneksi\s+terputus|masalah\s+jaringan|session\s+expired|sesi\s+berakhir|verifikasi\s+akun|verification\s+required|account\s+(?:suspended|restricted|banned|locked)|akun\s+(?:dibatasi|ditangguhkan|diblokir|dikunci)|community\s+guidelines|pelanggaran\s+pedoman|unable\s+to\s+(?:post|publish|upload|share)|tidak\s+(?:dapat|bisa)\s+(?:memposting|menerbitkan|mengunggah|membagikan)|cannot\s+(?:post|publish|upload))\b/i

function isBottomPublishLiftedByKeyboard(
  probeY: number,
  screenHeight: number,
  preCaptionPublishY: number | undefined,
): boolean {
  if (screenHeight <= 0) return false
  // Only dismiss the soft keyboard for bottom-bar publish buttons; never press BACK for top-header Publish (e.g. FB/IG).
  if (preCaptionPublishY !== undefined && preCaptionPublishY < screenHeight * 0.72) {
    return false
  }
  return probeY > screenHeight * 0.35 && probeY < screenHeight * 0.72
}

function detectPostPublishAnomaly(
  afterElements: readonly ScreenElement[],
  expectedPackages: readonly string[],
): { reason: string; message: string } | null {
  if (afterElements.length === 0) {
    return {
      reason: 'empty_screen',
      message:
        'Layar HP kosong setelah tombol terbitkan ditekan — verifikasi status unggahan di HP',
    }
  }
  if (detectScreenLocked(afterElements)) {
    return {
      reason: 'screen_locked',
      message:
        'Layar HP terkunci setelah tombol terbitkan ditekan — verifikasi status unggahan di HP',
    }
  }
  if (
    afterElements.some(
      (el) =>
        APP_CRASH_ID_PATTERN.test(el.identifier) ||
        APP_CRASH_TEXT_PATTERN.test(`${el.text} ${el.label}`),
    )
  ) {
    return {
      reason: 'app_crashed',
      message:
        'Aplikasi tampak berhenti/crash setelah tombol terbitkan ditekan — periksa aplikasi di HP sebelum kirim ulang',
    }
  }
  if (detectLoginWall(afterElements, [])) {
    return {
      reason: 'login_wall',
      message:
        'Aplikasi meminta login setelah tombol terbitkan ditekan — periksa akun dan status unggahan di HP',
    }
  }
  const hasErrorDialog = afterElements.some((el) => {
    if (/dfpluginshopee7:id\/tv_message|tv_facebook_share_tip|tv_ai_generated/i.test(el.identifier)) {
      return false
    }
    if (
      POST_PUBLISH_ERROR_DIALOG_ID_PATTERN.test(el.identifier) ||
      /alertdialog/i.test(el.type)
    ) {
      return true
    }
    const copy = `${el.text} ${el.label}`.trim()
    return copy.length > 0 && copy.length <= 240 && POST_PUBLISH_ERROR_DIALOG_TEXT_PATTERN.test(copy)
  })
  if (hasErrorDialog) {
    return {
      reason: 'error_dialog',
      message:
        'Dialog error atau pembatasan muncul setelah tombol terbitkan ditekan — verifikasi status unggahan di HP sebelum kirim ulang',
    }
  }
  const hasTargetAppNode = afterElements.some((el) =>
    expectedPackages.some(
      (pkg) =>
        el.identifier.startsWith(`${pkg}:`) || el.identifier.startsWith(`${pkg}.`),
    ),
  )
  const hasIdentifiableNodes = afterElements.some((el) => el.identifier.includes(':id/'))
  if (
    !hasTargetAppNode &&
    hasIdentifiableNodes &&
    afterElements.every(
      (el) =>
        !el.identifier.includes(':id/') ||
        SYSTEM_OR_LAUNCHER_PACKAGE_PATTERN.test(el.identifier),
    )
  ) {
    return {
      reason: 'returned_to_launcher',
      message:
        'Aplikasi keluar ke layar sistem/beranda HP setelah tombol terbitkan ditekan — verifikasi status unggahan di HP',
    }
  }
  return null
}

const MORE_MENU_PATTERNS: readonly RegExp[] = [
  /\b(more|lainnya|menu|options|share|bagikan|three_dots)\b/,
  /\.\.\.|⋯|⋮/,
]

const ADD_PRODUCT_LINK_PATTERNS: readonly RegExp[] = [
  /com\.shopee\.id\.dfpluginshopee16:id\/(?:add_product_panel_view|tv_add_product_title|tv_add_more)\b/,
  /\b(tambahkan link|tambah tautan|add link|add product|tambah produk|tambah lainnya|tautkan produk|link product|keranjang kuning|keranjang|etalase|produk affiliate|showcase)\b/,
]

const EDIT_OR_ADD_LINK_PATTERNS: readonly RegExp[] = [
  /\b(edit post|edit video)\b/,
  ...ADD_PRODUCT_LINK_PATTERNS,
]

const CART_SAVE_PATTERNS: readonly RegExp[] = [
  /\b(save|simpan|selesai|done|confirm|konfirmasi|post|terapkan|apply|tambah|add)\b/,
]

export const POPUP_DISMISS_PATTERNS: readonly RegExp[] = [
  /com\.android\.permissioncontroller:id\/permission_deny_button\b/,
  /com\.shopee\.id:id\/btn_next\b/,
  /com\.instagram\.android:id\/bb_primary_action_container\b/,
  /\bclose\s+sheet\b/,
  /\b(don['’]t allow|deny|tolak|jangan izinkan|not now|nanti saja|lain kali|jangan sekarang|skip|lewati|dismiss|got it|mengerti|allow while using|saat aplikasi digunakan|izinkan)\b/,
]

const PROFILE_TAB_PATTERNS: readonly RegExp[] = [
  /com\.ss\.android\.ugc\.trill:id\/osg\b/,
  /\bbuka\s+profil\b/,
  /\b(profile|profil|saya|me|you|akun)\b/,
]

const ACCOUNT_SWITCHER_PATTERNS: readonly RegExp[] = [
  /\b(switch account|ganti akun|beralih akun|pengalih\s+profil|profile\s+switcher|account_switcher|change account|pilih akun|switch_account|profile_handle|unique_id|nickname)\b/,
  /com\.ss\.android\.ugc\.trill:id\/(?:title|teq)\b/,
]

const COPY_LINK_PATTERNS: readonly RegExp[] = [
  /\b(copy link|salin tautan|salin link)\b/,
]

const SHARE_POST_PATTERNS: readonly RegExp[] = [
  /\b(share|bagikan)\b/,
]

const COMMENT_BUTTON_PATTERNS: readonly RegExp[] = [
  /\b(comment|comments|komentar|komentari|beri komentar)\b/,
  /\b(row_feed_button_comment|comment_button|feed_comment)\b/,
]

const COMMENT_INPUT_PATTERNS: readonly RegExp[] = [
  /\b(write a comment|tulis komentar|add a comment|tambahkan komentar|komentari sebagai|comment as|tulis balasan|comment_composer|layout_comment_thread_edittext|comment_edit_text)\b/,
  /\bedittext\b/,
]

const COMMENT_SEND_PATTERNS: readonly RegExp[] = [
  /com\.instagram\.android:id\/layout_comment_thread_post_button_icon\b/,
  /\b(row_thread_composer_button_send|comment_post_button|send_button|post_comment)\b/,
  /\b(post|kirim|send|posting|balas|reply)\b/,
]

const PROFILE_POST_TILE_PATTERNS: readonly RegExp[] = [
  /:id\/cover\b/,
  /\b(preview_clip_thumbnail|video_info_container|tv_play_count|clips_grid_item|grid_item|media_item)\b/,
  /\b(reel|video|post|photo|foto)\b/,
]

function findCreateButton(
  elements: readonly ScreenElement[],
  platform: ClaimedMobileUploadJob['platform'],
  calibration?: MobileCalibrationConfig,
): ScreenElement | null {
  const overrides = compileRoleOverrideMatchers(calibration, platform, 'create')
  for (const matcher of overrides) {
    const match = elements.find((element) => isTappable(element) && matchesCompiledMatcher(element, matcher))
    if (match) return match
  }
  if (platform === 'tiktok') {
    const exactNav = elements.find(
      (element) =>
        isTappable(element) &&
        (/com\.ss\.android\.ugc\.trill:id\/osa\b/i.test(element.identifier) ||
          /^(?:buat|create)$/i.test(element.label.trim()) ||
          /^(?:buat|create)$/i.test(element.text.trim())),
    )
    if (exactNav) return exactNav
    const nonShopFiltered = elements.filter(
      (element) =>
        !STORY_CREATE_EXCLUDE_PATTERN.test(`${element.text} ${element.label}`) &&
        !/\b(?:shop|toko|beli|voucher|diskon|welcome\s+offer|claim)\b/i.test(elementHaystack(element)),
    )
    return findElement(nonShopFiltered, CREATE_PATTERNS.tiktok)
  }
  const filtered = elements.filter(
    (element) => !STORY_CREATE_EXCLUDE_PATTERN.test(`${element.text} ${element.label}`),
  )
  return findElement(filtered, CREATE_PATTERNS[platform]) ?? findElement(elements, CREATE_PATTERNS[platform])
}

function findProfileTab(
  elements: readonly ScreenElement[],
  platform?: CalibrationPlatform,
  calibration?: MobileCalibrationConfig,
  exactOnly = false,
): ScreenElement | null {
  if (platform && calibration) {
    const overrides = compileRoleOverrideMatchers(calibration, platform, 'profileTab')
    for (const matcher of overrides) {
      const match = elements.find((element) => isTappable(element) && matchesCompiledMatcher(element, matcher))
      if (match) return match
    }
  }
  const isOtherUserAvatar = (element: ScreenElement): boolean => {
    if (/\buser_avatar\b/i.test(element.identifier)) return true
    const label = element.label.trim().toLowerCase()
    if (/^foto\s+profil\b/.test(label)) return true
    if (/^profile\s+picture\b/.test(label)) return true
    if (/^profil\s+/.test(label) && !/^profil,\s*tab\b/.test(label)) return true
    return false
  }
  const candidates = elements.filter((element) => isTappable(element) && !isOtherUserAvatar(element))
  const exactTab = candidates.find(
    (element) =>
      /com\.ss\.android\.ugc\.trill:id\/osg\b/i.test(element.identifier) ||
      /com\.instagram\.android:id\/profile_tab\b/i.test(element.identifier) ||
      /^(?:profil|profile|saya|me|you|akun)(?:,\s*tab\b.*)?$/i.test(element.label.trim()) ||
      /^(?:profil|profile|saya|me|you|akun)$/i.test(element.text.trim()) ||
      /^buka\s+profil$/i.test(element.label.trim()),
  )
  return exactTab ?? (exactOnly ? null : findElement(candidates, PROFILE_TAB_PATTERNS))
}

/**
 * Opens the app's Profile tab. `opened` is false when the tab never showed up; `elements` is then
 * the last screen that was read, empty when nothing could be read.
 *
 * Shopee often starts inside a live stream that hides its tab bar and is hard to read. One BACK
 * leads from there to its home screen (measured on a Galaxy A30); more than one could leave the app.
 */
async function openProfileTab(phone: {
  platform: CalibrationPlatform
  calibration: MobileCalibrationConfig | undefined
  exactOnly?: boolean
  /** How often the app is opened before giving up. */
  attempts: number
  /** Whether this screen names the active account, so the profile page has loaded. */
  showsAccount: (elements: readonly ScreenElement[]) => boolean
  /** Whether a screen without tabs may already be the profile page; apps reopen where they were left. */
  canStartOnProfile: boolean
  read: () => Promise<ScreenElement[]>
  tap: (element: ScreenElement) => Promise<boolean>
  back: () => Promise<void>
  relaunch: () => Promise<void>
  settle: () => Promise<void>
}): Promise<{ opened: boolean; elements: ScreenElement[] }> {
  let elements: ScreenElement[] = []
  for (let attempt = 0; attempt < phone.attempts; attempt += 1) {
    if (attempt > 0) await phone.relaunch()
    for (let look = 0; look < 2; look += 1) {
      if (look > 0) {
        if (phone.platform === 'shopee') await phone.back()
        await phone.settle()
      }
      elements = await phone.read()
      // Android's own bars list notifications, and "1 person you follow" is not a profile tab.
      if (isAppScreenUnread(elements)) continue
      const tab = findProfileTab(elements, phone.platform, phone.calibration, phone.exactOnly)
      if (tab) {
        if (!(await phone.tap(tab))) return { opened: false, elements }
        for (let load = 0; load < 2; load += 1) {
          await phone.settle()
          elements = await phone.read()
          if (phone.showsAccount(elements)) break
        }
        return { opened: true, elements }
      }
      if (phone.canStartOnProfile && phone.showsAccount(elements)) return { opened: true, elements }
      // A locked phone or a login page has no tabs either; looking longer will not change that.
      if (detectScreenLocked(elements) || detectLoginWall(elements, [])) return { opened: false, elements }
    }
  }
  return { opened: false, elements }
}

function findProfilePostTile(elements: readonly ScreenElement[]): ScreenElement | null {
  const isIgnoredProfileElement = (element: ScreenElement): boolean => {
    if (/(?:drafts_thumbnail|drafts_text|profile_tab_icon_view)/i.test(element.identifier)) return true
    const label = element.label.trim().toLowerCase()
    const text = element.text.trim().toLowerCase()
    if (/^drafts?$/.test(label) || /^drafts?$/.test(text)) return true
    return /^(?:video|postingan|video privat|favorit|video yang disukai|video yang diposting ulang)$/.test(
      label,
    )
  }
  const candidates = elements.filter((element) => !isIgnoredProfileElement(element))
  return findElement(candidates, PROFILE_POST_TILE_PATTERNS)
}

const CAMERA_GALLERY_TILE_PATTERN = /(?:open\s+camera|^camera$|^kamera$)/i

export function isCameraGalleryTile(element: ScreenElement): boolean {
  return CAMERA_GALLERY_TILE_PATTERN.test(`${element.text.trim()} ${element.label.trim()}`.trim())
}

/**
 * The search result that shares the most words with the product, the first one on a tie. Shop titles
 * add or drop words, and other shops sell a product under the same name, so the first loose match
 * is not good enough.
 */
export function pickProductTitle(candidates: readonly ScreenElement[], productName: string): ScreenElement | null {
  const words = [...new Set(productName.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])]
  const titleOf = (element: ScreenElement) => `${element.text} ${element.label}`.toLowerCase()
  if (words.length === 0) {
    const wanted = productName.trim().toLowerCase()
    return candidates.find((element) => titleOf(element).includes(wanted)) ?? null
  }
  let best: { element: ScreenElement; hits: number } | null = null
  for (const element of candidates) {
    const title = titleOf(element)
    const hits = words.filter((word) => title.includes(word)).length
    if (hits * 2 >= words.length && hits > (best?.hits ?? 0)) best = { element, hits }
  }
  return best?.element ?? null
}

export function findFirstGalleryVideo(
  elements: readonly ScreenElement[],
  platform: ClaimedMobileUploadJob['platform'],
  mediaPatterns: readonly RegExp[],
  isPhoto = false,
): ScreenElement | null {
  const candidates = elements.filter((element) => isTappable(element) && !isCameraGalleryTile(element))
  const exactFile = findElement(candidates, mediaPatterns.slice(0, 2))
  if (exactFile) return exactFile

  if (platform === 'instagram') {
    if (isPhoto) {
      return (
        candidates.find(
          (element) =>
            /com\.instagram\.android:id\/gallery_grid_item_thumbnail\b/i.test(element.identifier) &&
            !/\bvideo\b/i.test(element.label),
        ) ?? null
      )
    }
    const videoThumb = candidates.find(
      (element) =>
        /com\.instagram\.android:id\/gallery_grid_item_thumbnail\b/i.test(element.identifier) &&
        /\bvideo\b/i.test(element.label),
    )
    if (videoThumb) return videoThumb
    const anyThumb = candidates.find((element) =>
      /com\.instagram\.android:id\/gallery_grid_item_thumbnail\b/i.test(element.identifier),
    )
    if (anyThumb) return anyThumb
  }

  if (platform === 'tiktok') {
    const tikTokTile = candidates.find((element) =>
      /com\.ss\.android\.ugc\.trill:id\/p29\b/i.test(element.identifier),
    )
    if (tikTokTile) return tikTokTile
  }

  if (platform === 'shopee') {
    const shopeeCheckbox = candidates.find((element) =>
      /com\.shopee\.id:id\/ll_check\b/i.test(element.identifier),
    )
    if (shopeeCheckbox) return shopeeCheckbox
    const shopeeTile = candidates.find((element) =>
      /com\.shopee\.id:id\/iv_picture\b/i.test(element.identifier),
    )
    if (shopeeTile) return shopeeTile
  }

  return findElement(candidates, mediaPatterns.slice(2))
}

function parseScreenDimensions(rawText: string): { width: number; height: number } {
  try {
    const parsed = JSON.parse(rawText.trim()) as { width?: unknown; height?: unknown }
    if (
      typeof parsed.width === 'number' &&
      Number.isFinite(parsed.width) &&
      parsed.width > 100 &&
      typeof parsed.height === 'number' &&
      Number.isFinite(parsed.height) &&
      parsed.height > 100
    ) {
      return { width: parsed.width, height: parsed.height }
    }
  } catch {
    // Fall through to text size pattern matching.
  }
  const match = /(\d{3,4})\s*[x×]\s*(\d{3,4})/i.exec(rawText)
  if (match?.[1] && match[2]) {
    return { width: Number(match[1]), height: Number(match[2]) }
  }
  const widthMatch = /"width"\s*:\s*(\d{3,4})/i.exec(rawText)
  const heightMatch = /"height"\s*:\s*(\d{3,4})/i.exec(rawText)
  if (widthMatch?.[1] && heightMatch?.[1]) {
    return { width: Number(widthMatch[1]), height: Number(heightMatch[1]) }
  }
  return { width: 1080, height: 2340 }
}

function findCommentInput(
  elements: readonly ScreenElement[],
  platform?: CalibrationPlatform,
  calibration?: MobileCalibrationConfig,
): ScreenElement | null {
  if (platform && calibration) {
    const overrides = compileRoleOverrideMatchers(calibration, platform, 'commentInput')
    for (const matcher of overrides) {
      const match = elements.find(
        (element) =>
          isTappable(element) &&
          matchesCompiledMatcher(element, matcher) &&
          !/\b(send_button|comment_post_button|row_thread_composer_button_send)\b/i.test(
            element.identifier,
          ),
      )
      if (match) return match
    }
  }
  for (const pattern of COMMENT_INPUT_PATTERNS) {
    const match = elements.find(
      (element) =>
        isTappable(element) &&
        pattern.test(elementHaystack(element)) &&
        !/\b(send_button|comment_post_button|row_thread_composer_button_send)\b/i.test(
          element.identifier,
        ),
    )
    if (match) return match
  }
  return null
}

function findCommentSendButton(
  elements: readonly ScreenElement[],
  platform?: CalibrationPlatform,
  calibration?: MobileCalibrationConfig,
): ScreenElement | null {
  if (platform && calibration) {
    const overrides = compileRoleOverrideMatchers(calibration, platform, 'commentSend')
    for (const matcher of overrides) {
      const match = elements.find(
        (element) =>
          isTappable(element) &&
          !/edittext/i.test(element.type) &&
          matchesCompiledMatcher(element, matcher),
      )
      if (match) return match
    }
  }
  for (const pattern of COMMENT_SEND_PATTERNS) {
    const match = elements.find(
      (element) =>
        isTappable(element) &&
        !/edittext/i.test(element.type) &&
        pattern.test(elementHaystack(element)),
    )
    if (match) return match
  }
  return null
}

export interface PlatformScreenDiagnostic {
  elementCount: number
  matchedRoles: {
    create: boolean
    gallery: boolean
    next: boolean
    caption: boolean
    publish: boolean
    profileTab: boolean
    accountSwitcher: boolean
    share: boolean
    copyLink: boolean
    cartEdit: boolean
    cartAddLink: boolean
    cartSave: boolean
    commentButton: boolean
    commentInput: boolean
    commentSend: boolean
  }
}

/**
 * Pure selector-calibration diagnostic for inspecting a raw `mobile_list_elements_on_screen`
 * payload against every upload, TikTok cart, & self-comment selector role without sending any taps.
 */
export function diagnosePlatformScreenElements(
  rawText: string,
  platform: ClaimedMobileUploadJob['platform'],
  calibration?: MobileCalibrationConfig,
): PlatformScreenDiagnostic {
  const elements = parseScreenElements(rawText)
  return {
    elementCount: elements.length,
    matchedRoles: {
      create: Boolean(findCreateButton(elements, platform, calibration)),
      gallery: Boolean(findCalibratedElement(elements, platform, 'gallery', GALLERY_ENTRY_PATTERNS, calibration)),
      next: Boolean(findCalibratedElement(elements, platform, 'next', NEXT_PATTERNS, calibration)),
      caption: Boolean(findCalibratedElement(elements, platform, 'caption', CAPTION_PATTERNS, calibration)),
      publish: Boolean(findPublishButton(elements, platform, calibration)),
      profileTab: Boolean(findProfileTab(elements, platform, calibration)),
      accountSwitcher: Boolean(
        findCalibratedElement(elements, platform, 'accountSwitcher', ACCOUNT_SWITCHER_PATTERNS, calibration),
      ),
      share: Boolean(findCalibratedElement(elements, platform, 'share', SHARE_POST_PATTERNS, calibration)),
      copyLink: Boolean(findCalibratedElement(elements, platform, 'copyLink', COPY_LINK_PATTERNS, calibration)),
      cartEdit: Boolean(findCalibratedElement(elements, platform, 'cartEdit', EDIT_OR_ADD_LINK_PATTERNS, calibration)),
      cartAddLink: Boolean(
        findCalibratedElement(elements, platform, 'cartAddLink', ADD_PRODUCT_LINK_PATTERNS, calibration),
      ),
      cartSave: Boolean(findCalibratedElement(elements, platform, 'cartSave', CART_SAVE_PATTERNS, calibration)),
      commentButton: Boolean(
        findCalibratedElement(elements, platform, 'commentButton', COMMENT_BUTTON_PATTERNS, calibration),
      ),
      commentInput: Boolean(findCommentInput(elements, platform, calibration)),
      commentSend: Boolean(findCommentSendButton(elements, platform, calibration)),
    },
  }
}

export interface DefaultMobileMcpUploadDriverOptions {
  stepDelayMs?: number
  stepJitterMs?: number
  random?: () => number
  readDeviceClipboard?: (serial: string, signal?: AbortSignal) => Promise<string | null>
  captureFailureScreenshot?: (serial: string) => Promise<CapturedFailureScreenshot | undefined>
  getCalibration?: () => MobileCalibrationConfig | undefined
  prepareUploadWithFlow?: UploadFlowPreparer
}

/**
 * Default Mobile MCP UI driver for TikTok, Instagram, Facebook, and Shopee.
 *
 * Enforces a strict `publishTapped` safety boundary:
 * - Pre-publish errors return `{ outcome: 'failed' }` (safe to reschedule/retry).
 * - Any error or ambiguity once the final publish button has been tapped returns
 *   `{ outcome: 'uncertain' }` so the server marks the job `unknown` and never double-posts.
 */
export function createDefaultMobileMcpUploadDriver(
  invokeTool: MobileToolInvoker,
  options?: DefaultMobileMcpUploadDriverOptions,
): MobilePlatformUploadDriver {
  const stepDelayMs = options?.stepDelayMs ?? 1200
  const stepJitterMs =
    options?.stepJitterMs ?? (stepDelayMs > 0 ? Math.min(600, Math.round(stepDelayMs * 0.35)) : 0)
  const rng = options?.random ?? Math.random
  const captureFailureScreenshot = (serial: string) =>
    options?.captureFailureScreenshot
      ? options.captureFailureScreenshot(serial)
      : captureMobileFailureScreenshot(invokeTool, serial)

  function stepPause(signal?: AbortSignal): Promise<void> {
    if (stepDelayMs <= 0 && stepJitterMs <= 0) return Promise.resolve()
    const jitter = stepJitterMs > 0 ? Math.floor(rng() * (stepJitterMs + 1)) : 0
    return delay(stepDelayMs + jitter, signal)
  }

  async function waitAtLeast(minMs: number, signal?: AbortSignal): Promise<void> {
    if (stepDelayMs <= 0) return
    await delay(Math.max(stepDelayMs, minMs), signal)
  }

  async function dismissKnownOverlayIfPresent(
    serial: string,
    elements: ScreenElement[],
    platform: ClaimedMobileUploadJob['platform'],
    signal?: AbortSignal,
  ): Promise<ScreenElement[]> {
    const overlayDismiss =
      platform === 'instagram'
        ? elements.find(
            (el) =>
              isTappable(el) &&
              (/^\s*close\s+sheet\s*$/i.test(el.label) ||
                /^\s*(?:start\s+new\s+video|mulai\s+video\s+baru)\s*$/i.test(el.text.trim() || el.label.trim()) ||
                /com\.instagram\.android:id\/bb_primary_action_container\b/i.test(el.identifier)),
          )
        : platform === 'shopee'
          ? elements.find(
              (el) =>
                isTappable(el) &&
                /com\.shopee\.id:id\/btn_next\b/i.test(el.identifier) &&
                elements.some((other) => /fl_education_tips|kualitas upload/i.test(elementHaystack(other))),
            )
          : undefined
    if (!overlayDismiss) return elements
    const dismissRes = await tapElement(serial, overlayDismiss, signal).catch(() => null)
    if (!dismissRes || dismissRes.isError) return elements
    await stepPause(signal)
    return inspectScreen(serial, signal)
  }

  async function tapElement(
    serial: string,
    element: ScreenElement,
    signal?: AbortSignal,
  ): Promise<CallToolResult> {
    if (element.x !== undefined && element.y !== undefined) {
      let targetX = element.x
      let targetY = element.y
      if (stepDelayMs > 0 && (element.width ?? 0) >= 20 && (element.height ?? 0) >= 20) {
        const maxDx = Math.min(4, Math.floor((element.width ?? 0) * 0.08))
        const maxDy = Math.min(4, Math.floor((element.height ?? 0) * 0.08))
        const dx = maxDx > 0 ? Math.round((rng() * 2 - 1) * maxDx) : 0
        const dy = maxDy > 0 ? Math.round((rng() * 2 - 1) * maxDy) : 0
        targetX = Math.max(0, targetX + dx)
        targetY = Math.max(0, targetY + dy)
      }
      return invokeTool(
        serial,
        'mobile_click_on_screen_at_coordinates',
        { x: targetX, y: targetY },
        signal,
      )
    }
    return invokeTool(serial, 'mobile_click_on_screen_at_coordinates', { ref: element.ref }, signal)
  }

  async function tapPublishButton(
    serial: string,
    element: ScreenElement,
    behavior: PlatformCalibrationBehavior | undefined,
    signal?: AbortSignal,
  ): Promise<{ result: CallToolResult; modeTag: string }> {
    const mode = behavior?.publishTapMode ?? 'coordinate'
    if (mode === 'ref' && element.ref) {
      return {
        result: await invokeTool(
          serial,
          'mobile_click_on_screen_at_coordinates',
          { ref: element.ref },
          signal,
        ),
        modeTag: `(ref:${element.ref})`,
      }
    }
    if (mode === 'short_press' && element.x !== undefined && element.y !== undefined) {
      const duration = behavior?.publishTapDurationMs ?? 80
      return {
        result: await invokeTool(
          serial,
          'mobile_long_press_on_screen_at_coordinates',
          { x: element.x, y: element.y, duration },
          signal,
        ),
        modeTag: `(short_press:${duration}ms)`,
      }
    }
    return {
      result: await tapElement(serial, element, signal),
      modeTag: '',
    }
  }

  async function collectPostPublishDiagnostic(
    serial: string,
    afterElements: readonly ScreenElement[],
    signal?: AbortSignal,
  ): Promise<string | null> {
    const noticeNode = afterElements.find((el) => {
      const hay = `${el.identifier} ${el.type}`.toLowerCase()
      const txt = el.text.trim() || el.label.trim()
      if (!txt || txt.length > 140) return false
      return (
        /(?:toast|snackbar|alert|error|warning|dialog|tip_text|notice)/i.test(hay) &&
        !/facebook_share_tip|tv_ai_generated/i.test(el.identifier)
      )
    })
    if (noticeNode) {
      const text = (noticeNode.text.trim() || noticeNode.label.trim()).replace(/\s+/g, ' ').slice(0, 120)
      return `ui:${text}`
    }
    if (stepDelayMs <= 0) return null
    const logsRes = await invokeTool(serial, 'mobile_get_device_logs', { limit: 25 }, signal).catch(
      () => null,
    )
    if (!logsRes || logsRes.isError) return null
    const rawLogs = extractResultText(logsRes)
    const lines = rawLogs
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i]
      if (/(?:toast|snackbar|notificationmanager.*toast|btn_post|dfpluginshopee16.*(?:error|fail|block|limit|verify|invalid))/i.test(line)) {
        return `log:${line.replace(/\s+/g, ' ').slice(0, 120)}`
      }
    }
    return null
  }

  async function inspectScreen(
    serial: string,
    signal?: AbortSignal,
    onTransientDumpError?: (attempt: number) => Promise<void>,
  ): Promise<ScreenElement[]> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await invokeTool(
        serial,
        'mobile_list_elements_on_screen',
        { format: 'json' },
        signal,
      )
      if (!result.isError) {
        const elements = parseScreenElements(extractResultText(result))
        if (attempt >= 2 || !isAppScreenUnread(elements)) return elements
        if (stepDelayMs > 0) await delay(stepDelayMs, signal)
        continue
      }
      const message = extractResultText(result) || 'Gagal membaca elemen layar HP'
      if (attempt < 2 && TRANSIENT_UI_DUMP_ERROR_PATTERN.test(message)) {
        if (onTransientDumpError) {
          await onTransientDumpError(attempt)
        } else if (stepDelayMs > 0) {
          await delay(Math.max(stepDelayMs, 2500), signal)
        }
        continue
      }
      throw new Error(message)
    }
    throw new Error('Gagal membaca elemen layar HP')
  }

  async function listInstalledApps(serial: string, signal?: AbortSignal): Promise<CallToolResult> {
    if (stepDelayMs > 0) {
      // Return to Home first so any heavy foreground video/live stream from a prior run
      // stops decoding and cannot starve PackageManager during `mobile_list_apps`.
      await resetToHomeScreen(serial, signal)
      await delay(600, signal)
    }
    const first = await invokeTool(serial, 'mobile_list_apps', {}, signal)
    if (!first.isError || stepDelayMs <= 0) return first
    await delay(2000, signal)
    return invokeTool(serial, 'mobile_list_apps', {}, signal)
  }

  async function dismissBlockingPopupIfNeeded(
    serial: string,
    elements: ScreenElement[],
    expectedPatterns: readonly RegExp[],
    signal?: AbortSignal,
    platform?: CalibrationPlatform,
    calibration?: MobileCalibrationConfig,
  ): Promise<ScreenElement[]> {
    if (findElement(elements, expectedPatterns)) return elements
    const publishPatterns = platform
      ? resolveRolePatterns(platform, 'publish', defaultPublishPatterns(platform), calibration)
      : PUBLISH_PATTERNS
    const cartSavePatterns = platform
      ? resolveRolePatterns(platform, 'cartSave', CART_SAVE_PATTERNS, calibration)
      : CART_SAVE_PATTERNS
    const popupPatterns = platform
      ? resolveRolePatterns(platform, 'popupDismiss', POPUP_DISMISS_PATTERNS, calibration)
      : POPUP_DISMISS_PATTERNS
    const popupButton = elements.find((element) => {
      if (!isTappable(element)) return false
      const haystack = elementHaystack(element)
      if (publishPatterns.some((p) => p.test(haystack))) return false
      if (cartSavePatterns.some((p) => p.test(haystack))) return false
      return popupPatterns.some((p) => p.test(haystack))
    })
    if (!popupButton) return elements
    const dismissRes = await tapElement(serial, popupButton, signal).catch(() => null)
    if (!dismissRes || dismissRes.isError) return elements
    await stepPause(signal)
    return inspectScreen(serial, signal)
  }

  async function ensureTargetAccountActive(
    serial: string,
    expectedUsername: string,
    initialElements: ScreenElement[],
    signal?: AbortSignal,
    platform?: CalibrationPlatform,
    calibration?: MobileCalibrationConfig,
  ): Promise<
    | { ok: true; elements: ScreenElement[]; switched: boolean }
    | { ok: false; elements: ScreenElement[]; mismatchedHandle: string }
  > {
    const expectedHandle = expectedUsername.trim().replace(/^@+/, '').toLowerCase()
    const findMismatch = (list: readonly ScreenElement[], username: string): string | null => {
      // Both show the active handle without "@", where the general check would miss it.
      const active =
        platform === 'instagram'
          ? extractInstagramTitleHandle(list)
          : platform === 'shopee'
            ? extractShopeeProfileHandle(list, calibration)
            : null
      if (active) return active === expectedHandle ? null : active
      return detectAccountMismatch(list, username)
    }
    const initialMismatch = findMismatch(initialElements, expectedUsername)
    if (!initialMismatch) {
      return { ok: true, elements: initialElements, switched: false }
    }

    let elements = initialElements
    let currentMismatch: string = initialMismatch
    const expectedClean = expectedUsername.trim().replace(/^@+/, '').toLowerCase()
    const escapedExpected = expectedClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const escapedMismatch = currentMismatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

    const switcherPatterns = platform
      ? resolveRolePatterns(platform, 'accountSwitcher', ACCOUNT_SWITCHER_PATTERNS, calibration)
      : ACCOUNT_SWITCHER_PATTERNS
    const findSwitcherTrigger = (list: readonly ScreenElement[]) =>
      findElement(list, [
        ...switcherPatterns,
        new RegExp(`@${escapedMismatch}\\b`),
        ...(platform === 'instagram' ? [INSTAGRAM_PROFILE_TITLE_PATTERN] : []),
      ])

    let switcherTrigger = findSwitcherTrigger(elements)
    if (!switcherTrigger) {
      const profileTab = findProfileTab(elements, platform, calibration)
      if (profileTab) {
        const tapProfile = await tapElement(serial, profileTab, signal)
        if (!tapProfile.isError) {
          await stepPause(signal)
          elements = await inspectScreen(serial, signal)
          const postProfileMismatch = findMismatch(elements, expectedUsername)
          if (!postProfileMismatch) {
            return { ok: true, elements, switched: true }
          }
          currentMismatch = postProfileMismatch
          switcherTrigger = findSwitcherTrigger(elements)
        }
      }
    }

    if (!switcherTrigger) {
      return { ok: false, elements, mismatchedHandle: currentMismatch }
    }

    const openSwitcher = await tapElement(serial, switcherTrigger, signal)
    if (openSwitcher.isError) {
      return { ok: false, elements, mismatchedHandle: currentMismatch }
    }
    await stepPause(signal)
    elements = await inspectScreen(serial, signal)

    const targetAccountOption = findElement(elements, [
      new RegExp(`(?:^|[@\\s])${escapedExpected}(?:$|[^a-z0-9._-])`),
    ])
    if (!targetAccountOption) {
      return { ok: false, elements, mismatchedHandle: currentMismatch }
    }

    const selectTarget = await tapElement(serial, targetAccountOption, signal)
    if (selectTarget.isError) {
      return { ok: false, elements, mismatchedHandle: currentMismatch }
    }
    await stepPause(signal)
    elements = await inspectScreen(serial, signal)

    const remainingMismatch = findMismatch(elements, expectedUsername)
    if (remainingMismatch) {
      return { ok: false, elements, mismatchedHandle: remainingMismatch }
    }
    return { ok: true, elements, switched: true }
  }

  /**
   * Home feeds never show who is logged in, so read it from the Profile tab and switch when the
   * phone's other slot is active (ADR-0081). A post on the wrong account cannot be taken back, so
   * an account that could not be read stops the job too (ADR-0101).
   */
  async function confirmActiveAccount(
    job: ClaimedMobileUploadJob,
    packageName: string,
    calibration: MobileCalibrationConfig | undefined,
    signal?: AbortSignal,
  ): Promise<{ ok: true } | { ok: false; failureCode: string; failureMessage: string }> {
    // Facebook only exposes a display name, which cannot be compared with the registry handle.
    if (stepDelayMs <= 0 || job.platform === 'facebook') return { ok: true }
    const expected = job.expectedUsername.trim().replace(/^@+/, '').toLowerCase()
    // Only the account's own name counts: a bio may well mention the account we are looking for.
    const activeHandle = (list: readonly ScreenElement[]): string | null => {
      if (job.platform === 'shopee') return extractShopeeProfileHandle(list, calibration)
      const handle =
        (job.platform === 'instagram' ? extractInstagramTitleHandle(list) : null) ??
        extractActiveProfileHandle(list, job.platform, calibration)
      return handle?.trim().replace(/^@+/, '').toLowerCase() ?? null
    }
    const start = async () => {
      await invokeTool(job.deviceSerial, 'mobile_terminate_app', { packageName }, signal).catch(() => {})
      await delay(800, signal)
      const launched = await invokeTool(job.deviceSerial, 'mobile_launch_app', { packageName }, signal)
      await waitAtLeast(4500, signal)
      return !launched.isError
    }
    // Launching is tried again by the job itself, which then reports the real reason.
    if (!(await start())) return { ok: true }
    const read = () =>
      inspectScreen(job.deviceSerial, signal).catch(() => {
        signal?.throwIfAborted()
        return []
      })

    const profile = await openProfileTab({
      platform: job.platform,
      calibration,
      exactOnly: true,
      attempts: 2,
      showsAccount: (list) => activeHandle(list) !== null,
      canStartOnProfile: job.platform === 'shopee',
      read,
      tap: async (element) => !(await tapElement(job.deviceSerial, element, signal)).isError,
      back: async () => {
        await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
      },
      relaunch: async () => void (await start()),
      settle: () => waitAtLeast(2500, signal),
    })
    let elements = profile.elements
    if (profile.opened) {
      // Apps like to put questions of their own on top of the profile, and the name loads late.
      for (let look = 0; look < 3 && !activeHandle(elements); look += 1) {
        const uncovered = await dismissBlockingPopupIfNeeded(
          job.deviceSerial,
          elements,
          [],
          signal,
          job.platform,
          calibration,
        ).catch(() => elements)
        if (uncovered === elements) await waitAtLeast(2500, signal)
        elements = uncovered === elements ? await read() : uncovered
      }
      if (activeHandle(elements) === expected) return { ok: true }
      const other = activeHandle(elements)
      if (other) {
        const check = await ensureTargetAccountActive(
          job.deviceSerial,
          job.expectedUsername,
          elements,
          signal,
          job.platform,
          calibration,
        )
        elements = check.elements
        if (check.ok && !activeHandle(elements)) {
          await waitAtLeast(2500, signal)
          elements = await read()
        }
        if (check.ok && activeHandle(elements) === expected) return { ok: true }
        return {
          ok: false,
          failureCode: 'account_switch_failed',
          failureMessage: `Gagal pindah profil ke @${job.expectedUsername} (masih aktif @${activeHandle(elements) ?? other}) — pastikan akun sudah login di Slot HP`,
        }
      }
    }
    if (detectScreenLocked(elements)) {
      return {
        ok: false,
        failureCode: 'device_screen_locked',
        failureMessage: 'Layar HP terkunci — matikan kunci layar, lalu jadwalkan ulang',
      }
    }
    if (detectLoginWall(elements, [])) {
      return {
        ok: false,
        failureCode: 'login_required',
        failureMessage: `Aplikasi ${job.platform} belum login untuk akun @${job.expectedUsername}`,
      }
    }
    return {
      ok: false,
      failureCode: 'account_unverified',
      failureMessage: `Belum diposting: akun yang aktif di ${job.platform} tidak terbaca, jadi belum pasti @${job.expectedUsername}. Buka profilnya di HP, lalu jadwalkan ulang`,
    }
  }

  async function waitUntilElement<T>(
    serial: string,
    initialElements: ScreenElement[],
    findMatch: (list: readonly ScreenElement[]) => T | null | undefined,
    maxRetries: number,
    waitMs: number,
    signal?: AbortSignal,
  ): Promise<{ elements: ScreenElement[]; match: T | null | undefined }> {
    let elements = initialElements
    let match = findMatch(elements)
    if (match || stepDelayMs <= 0) {
      return { elements, match }
    }
    for (let retry = 0; retry < maxRetries && !match; retry += 1) {
      await waitAtLeast(waitMs, signal)
      elements = await inspectScreen(serial, signal)
      match = findMatch(elements)
    }
    return { elements, match }
  }

  async function attachShopeeProductsBeforePublish(
    serial: string,
    initialElements: ScreenElement[],
    productNames: readonly string[],
    calibration: MobileCalibrationConfig | undefined,
    signal?: AbortSignal,
  ): Promise<
    | { ok: true; elements: ScreenElement[]; attachedCount: number }
    | { ok: false; failureCode: string; failureMessage: string }
  > {
    let elements = initialElements
    let attachedCount = 0

    for (let index = 0; index < productNames.length; index += 1) {
      const productName = productNames[index]?.trim() ?? ''
      if (!productName) continue

      const shopeeElements = elements.filter(
        (el) => !/com\.shopee\.id\.dfpluginshopee7:/i.test(el.identifier),
      )
      const entry =
        index === 0
          ? findCalibratedElement(shopeeElements, 'shopee', 'cartAddLink', ADD_PRODUCT_LINK_PATTERNS, calibration)
          : shopeeElements.find(
              (el) =>
                isTappable(el) &&
                (/com\.shopee\.id\.dfpluginshopee16:id\/tv_add_more\b/i.test(el.identifier) ||
                  /tambah\s+lainnya/i.test(`${el.text} ${el.label}`)),
            ) ?? findCalibratedElement(shopeeElements, 'shopee', 'cartAddLink', ADD_PRODUCT_LINK_PATTERNS, calibration)

      if (!entry) {
        if (index === 0) return { ok: true, elements, attachedCount: 0 }
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Tombol Tambah Lainnya tidak ditemukan untuk produk Shopee berikutnya',
        }
      }

      const tapEntry = await tapElement(serial, entry, signal)
      if (tapEntry.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Gagal membuka pemilih produk Shopee Video',
        }
      }
      await waitAtLeast(2500, signal)
      elements = await inspectScreen(serial, signal)

      const searchWait = await waitUntilElement(
        serial,
        elements,
        (list) => list.find((el) => isTappable(el) && /edittext/i.test(el.type) && (el.y ?? 0) < 550),
        3,
        2500,
        signal,
      )
      elements = searchWait.elements
      const searchInput = searchWait.match
      if (!searchInput) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Kolom pencarian produk Shopee tidak ditemukan',
        }
      }

      const tapSearch = await tapElement(serial, searchInput, signal)
      if (tapSearch.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Gagal memfokuskan kolom pencarian produk Shopee',
        }
      }
      const typeSearch = await invokeTool(
        serial,
        'mobile_type_keys',
        { text: productName, submit: true },
        signal,
      )
      if (typeSearch.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: `Gagal mencari produk "${productName}" di Shopee`,
        }
      }
      await waitAtLeast(2000, signal)
      elements = await inspectScreen(serial, signal)

      const isResultTitle = (el: ScreenElement) => !/edittext/i.test(el.type) && (el.y ?? 0) > 500
      const findResultTitle = (list: readonly ScreenElement[]) =>
        pickProductTitle(list.filter(isResultTitle), productName)
      const hasMatchingTitle = (list: readonly ScreenElement[]) => Boolean(findResultTitle(list))
      const hasNoResults = elements.some((el) => /hasil\s+tidak\s+ditemukan/i.test(`${el.text} ${el.label}`))
      if (hasNoResults || !hasMatchingTitle(elements)) {
        const semuaTab = elements.find(
          (el) =>
            isTappable(el) &&
            /^(?:semua|all)$/i.test(el.text.trim() || el.label.trim()) &&
            (el.y ?? 0) < 550,
        )
        if (semuaTab) {
          await tapElement(serial, semuaTab, signal).catch(() => {})
          await waitAtLeast(2000, signal)
          elements = await inspectScreen(serial, signal)
        }
      }

      const findTargetTambah = (list: readonly ScreenElement[]) => {
        const titleMatch = findResultTitle(list)
        const tambahButtons = list.filter(
          (el) => isTappable(el) && /^tambah$/i.test(el.text.trim() || el.label.trim()) && (el.y ?? 0) > 500,
        )
        return titleMatch && tambahButtons.length > 0
          ? [...tambahButtons].sort(
              (a, b) =>
                Math.abs((a.y ?? 0) - (titleMatch.y ?? 0)) - Math.abs((b.y ?? 0) - (titleMatch.y ?? 0)),
            )[0]
          : undefined
      }

      const tambahWait = await waitUntilElement(serial, elements, findTargetTambah, 2, 2000, signal)
      elements = tambahWait.elements
      const targetTambah = tambahWait.match

      if (!targetTambah) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: `Produk "${productName}" atau tombol Tambah tidak ditemukan di Shopee`,
        }
      }

      const tapTambah = await tapElement(serial, targetTambah, signal)
      if (tapTambah.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: `Gagal menekan Tambah untuk "${productName}" di Shopee`,
        }
      }
      await waitAtLeast(1500, signal)
      elements = await inspectScreen(serial, signal)

      const confirmWait = await waitUntilElement(
        serial,
        elements,
        (list) =>
          list.find(
            (el) => isTappable(el) && /^(?:selesai|simpan|konfirmasi)$/i.test(el.text.trim() || el.label.trim()),
          ) ?? findCalibratedElement(list, 'shopee', 'cartSave', CART_SAVE_PATTERNS, calibration),
        2,
        2000,
        signal,
      )
      elements = confirmWait.elements
      const confirmSheetBtn = confirmWait.match

      if (!confirmSheetBtn) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Tombol Selesai pada lembar Ubah Informasi Produk Shopee tidak ditemukan',
        }
      }

      const tapConfirm = await tapElement(serial, confirmSheetBtn, signal)
      if (tapConfirm.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Gagal menyimpan produk ke keranjang Shopee Video',
        }
      }
      await waitAtLeast(1500, signal)
      elements = await inspectScreen(serial, signal)

      const composerWait = await waitUntilElement(
        serial,
        elements,
        (list) =>
          Boolean(
            findPublishButton(list, 'shopee', calibration) ||
              findCaptionField(list, 'shopee', calibration),
          ),
        2,
        2000,
        signal,
      )
      elements = composerWait.elements
      const backOnComposer = Boolean(composerWait.match)
      if (!backOnComposer) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Layar Posting Shopee tidak muncul kembali setelah memilih produk',
        }
      }
      attachedCount += 1
    }

    return { ok: true, elements, attachedCount }
  }

  async function attachTikTokProductsBeforePublish(
    serial: string,
    initialElements: ScreenElement[],
    productNames: readonly string[],
    calibration: MobileCalibrationConfig | undefined,
    signal?: AbortSignal,
  ): Promise<
    | { ok: true; elements: ScreenElement[]; attachedCount: number }
    | { ok: false; failureCode: string; failureMessage: string }
  > {
    let elements = initialElements
    let attachedCount = 0

    for (const rawName of productNames) {
      const productName = rawName.trim()
      if (!productName) continue

      const linkTextMatch = (el: ScreenElement) =>
        isTappable(el) &&
        /^(?:link|add\s+link|tambahkan\s+tautan|tambahkan\s+link)$/i.test(
          el.text.trim() || el.label.trim(),
        )
      const linkEntry =
        elements.find(
          (el) => linkTextMatch(el) && /com\.ss\.android\.ugc\.trill:id\/(?:e20|zyf)\b/i.test(el.identifier),
        ) ??
        elements.find(linkTextMatch) ??
        findCalibratedElement(elements, 'tiktok', 'cartAddLink', ADD_PRODUCT_LINK_PATTERNS, calibration)

      if (!linkEntry) {
        if (attachedCount === 0) return { ok: true, elements, attachedCount: 0 }
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Menu Link keranjang TikTok tidak ditemukan untuk produk berikutnya',
        }
      }

      const tapLink = await tapElement(serial, linkEntry, signal)
      if (tapLink.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Gagal membuka menu Link pada layar Post TikTok',
        }
      }
      await stepPause(signal)
      elements = await inspectScreen(serial, signal)

      const productOption = elements.find(
        (el) =>
          isTappable(el) &&
          (/^(?:product|produk)$/i.test(el.text.trim() || el.label.trim()) ||
            (/com\.ss\.android\.ugc\.trill:id\/b9h\b/i.test(el.identifier) &&
              /product|produk/i.test(`${el.text} ${el.label}`))),
      )
      if (!productOption) {
        await invokeTool(serial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
        await stepPause(signal)
        elements = await inspectScreen(serial, signal)
        return {
          ok: false,
          failureCode: 'tiktok_product_link_unavailable',
          failureMessage: 'Opsi keranjang Product tidak tersedia pada menu Link akun TikTok ini',
        }
      }

      const tapProductOption = await tapElement(serial, productOption, signal)
      if (tapProductOption.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Gagal membuka pemilih produk showcase TikTok',
        }
      }
      await waitAtLeast(2000, signal)
      elements = await inspectScreen(serial, signal)

      const tikTokSearchWait = await waitUntilElement(
        serial,
        elements,
        (list) => list.find((el) => isTappable(el) && /edittext/i.test(el.type)),
        3,
        2500,
        signal,
      )
      elements = tikTokSearchWait.elements
      const initialSearch = tikTokSearchWait.match
      if (!initialSearch) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Kolom pencarian showcase produk TikTok tidak ditemukan',
        }
      }

      await tapElement(serial, initialSearch, signal)
      await waitAtLeast(1500, signal)
      elements = await inspectScreen(serial, signal)

      const activeSearch = elements.find((el) => isTappable(el) && /edittext/i.test(el.type))
      if (activeSearch) {
        await tapElement(serial, activeSearch, signal).catch(() => {})
      }
      const typeSearch = await invokeTool(
        serial,
        'mobile_type_keys',
        { text: productName, submit: true },
        signal,
      )
      if (typeSearch.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: `Gagal mencari produk "${productName}" di showcase TikTok`,
        }
      }
      await waitAtLeast(2500, signal)
      elements = await inspectScreen(serial, signal)

      const addButtonWait = await waitUntilElement(
        serial,
        elements,
        (list) =>
          list
            .filter(
              (el) =>
                isTappable(el) &&
                (/button_add_product/i.test(el.label) || /^\s*add\s*$/i.test(el.label) || /^\s*add\s*$/i.test(el.text)),
            )
            .sort((a, b) => (a.y ?? 0) - (b.y ?? 0))[0],
        2,
        2500,
        signal,
      )
      elements = addButtonWait.elements
      const topAddButton = addButtonWait.match
      if (!topAddButton) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: `Tombol Add untuk produk "${productName}" tidak ditemukan di showcase TikTok`,
        }
      }

      const tapAddProduct = await tapElement(serial, topAddButton, signal)
      if (tapAddProduct.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: `Gagal menekan Add pada produk "${productName}" di TikTok`,
        }
      }
      await waitAtLeast(2000, signal)
      elements = await inspectScreen(serial, signal)

      if (!elements.some((el) => /edit_anchor_/i.test(el.label))) {
        const sizeRes = await invokeTool(serial, 'mobile_get_screen_size', {}, signal).catch(() => null)
        const { width, height } = parseScreenDimensions(sizeRes ? extractResultText(sizeRes) : '')
        await invokeTool(
          serial,
          'mobile_click_on_screen_at_coordinates',
          { x: Math.round(width * 0.5), y: Math.round(height * 0.539) },
          signal,
        )
        await waitAtLeast(1500, signal)
        elements = await inspectScreen(serial, signal)
      }

      if (stepDelayMs > 0 && elements.some((el) => /edit_anchor_name_input/i.test(el.label))) {
        await invokeTool(serial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
        await waitAtLeast(1000, signal)
        elements = await inspectScreen(serial, signal)
      }

      const confirmAnchorBtn =
        elements.find((el) => isTappable(el) && /edit_anchor_add_button/i.test(el.label)) ??
        findCalibratedElement(elements, 'tiktok', 'cartSave', CART_SAVE_PATTERNS, calibration)

      if (!confirmAnchorBtn) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Tombol konfirmasi Edit Product Anchor TikTok tidak ditemukan',
        }
      }

      const tapConfirmAnchor = await tapElement(serial, confirmAnchorBtn, signal)
      if (tapConfirmAnchor.isError) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Gagal menyimpan produk keranjang kuning TikTok',
        }
      }
      await waitAtLeast(1500, signal)
      elements = await inspectScreen(serial, signal)

      const tikTokPostWait = await waitUntilElement(
        serial,
        elements,
        (list) =>
          Boolean(
            findPublishButton(list, 'tiktok', calibration) ||
              findCaptionField(list, 'tiktok', calibration),
          ),
        2,
        2000,
        signal,
      )
      elements = tikTokPostWait.elements
      const backOnPostScreen = Boolean(tikTokPostWait.match)
      if (!backOnPostScreen) {
        return {
          ok: false,
          failureCode: 'cart_attach_failed',
          failureMessage: 'Layar Post TikTok tidak muncul kembali setelah memilih produk',
        }
      }
      attachedCount += 1
    }

    return { ok: true, elements, attachedCount }
  }

  async function capturePublishedPermalink(
    serial: string,
    platform: ClaimedMobileUploadJob['platform'],
    expectedUsername: string,
    afterElements: readonly ScreenElement[],
    confirmedBySignal: boolean,
    signal?: AbortSignal,
    calibration?: MobileCalibrationConfig,
  ): Promise<string> {
    const directUrl = extractPublishedUrl(afterElements, platform)
    if (directUrl) return directUrl

    try {
      const uploadStillInProgress = afterElements.some((element) =>
        IN_PROGRESS_UPLOAD_PATTERN.test(elementHaystack(element)),
      )
      let copyButton = findCalibratedElement(afterElements, platform, 'copyLink', COPY_LINK_PATTERNS, calibration)
      if (!copyButton && confirmedBySignal && !uploadStillInProgress) {
        const shareButton = findCalibratedElement(afterElements, platform, 'share', SHARE_POST_PATTERNS, calibration)
        if (shareButton) {
          const shareTap = await tapElement(serial, shareButton, signal)
          if (!shareTap.isError) {
            await stepPause(signal)
            const shareElements = await inspectScreen(serial, signal)
            const inlineShareUrl = extractPublishedUrl(shareElements, platform)
            if (inlineShareUrl) return inlineShareUrl
            copyButton = findCalibratedElement(shareElements, platform, 'copyLink', COPY_LINK_PATTERNS, calibration)
          }
        }
      }

      if (copyButton) {
        const copyTap = await tapElement(serial, copyButton, signal)
        if (!copyTap.isError) {
          await stepPause(signal)
          if (options?.readDeviceClipboard) {
            const adbClip = await options.readDeviceClipboard(serial, signal).catch(() => null)
            const adbUrl = extractUrlFromText(adbClip, platform)
            if (adbUrl) return adbUrl
          }
          const mcpClip = await invokeTool(
            serial,
            'mobile_clipboard',
            {},
            signal,
          ).catch(() => null)
          if (mcpClip && !mcpClip.isError) {
            const clipUrl = extractUrlFromText(extractResultText(mcpClip), platform)
            if (clipUrl) return clipUrl
          }
        }
      }
    } catch {
      // Best-effort permalink enrichment must never fail a confirmed published post.
    }

    return canonicalProfileUrl(platform, expectedUsername)
  }

  async function resetToHomeScreen(serial: string, signal?: AbortSignal): Promise<void> {
    await invokeTool(serial, 'mobile_press_button', { button: 'HOME' }, signal).catch(() => {})
  }

  /**
   * Post the first self-comment (containing affiliate links) onto a Facebook or Instagram post.
   * Enforces a strict `commentSendTapped` boundary:
   * - Any pre-send error returns `{ status: 'failed' }` (safe to retry).
   * - Any error once Send/Post is tapped returns `{ status: 'uncertain' }` (never double-comments).
   */
  async function postSelfCommentOnPost(params: {
    serial: string
    platform: 'facebook' | 'instagram'
    expectedUsername: string
    targetPostUrl: string
    commentText: string
    currentElements: ScreenElement[]
    reopenUrlFirst: boolean
    calibration?: MobileCalibrationConfig
    signal?: AbortSignal
  }): Promise<PlatformSelfCommentOutcome> {
    let commentSendTapped = false
    const withCommentScreenshot = async (
      status: 'failed' | 'uncertain',
      failureCode: string,
      failureMessage: string,
    ): Promise<PlatformSelfCommentOutcome> => {
      const failureScreenshot = await captureFailureScreenshot(params.serial)
      return {
        status,
        failureCode,
        failureMessage,
        ...(failureScreenshot ? { failureScreenshot } : {}),
      }
    }

    try {
      params.signal?.throwIfAborted()
      await invokeTool(
        params.serial,
        'mobile_clipboard',
        { text: params.commentText },
        params.signal,
      ).catch(() => {})

      const fallbackProfileUrl = canonicalProfileUrl(params.platform, params.expectedUsername)
      const hasDirectPostUrl =
        /^https?:\/\//i.test(params.targetPostUrl) && params.targetPostUrl !== fallbackProfileUrl

      let elements = params.currentElements
      if (params.reopenUrlFirst && hasDirectPostUrl) {
        const opened = await invokeTool(
          params.serial,
          'mobile_open_url',
          { url: params.targetPostUrl },
          params.signal,
        )
        if (!opened.isError) {
          await stepPause(params.signal)
          elements = await inspectScreen(params.serial, params.signal)
        }
      }

      const commentInputPatterns = resolveRolePatterns(
        params.platform,
        'commentInput',
        COMMENT_INPUT_PATTERNS,
        params.calibration,
      )
      const commentButtonPatterns = resolveRolePatterns(
        params.platform,
        'commentButton',
        COMMENT_BUTTON_PATTERNS,
        params.calibration,
      )

      elements = await dismissBlockingPopupIfNeeded(
        params.serial,
        elements,
        [...commentInputPatterns, ...commentButtonPatterns],
        params.signal,
        params.platform,
        params.calibration,
      )

      const onInstagramFeed =
        params.platform === 'instagram' &&
        !hasDirectPostUrl &&
        Boolean(findProfileTab(elements, params.platform, params.calibration))

      if (
        onInstagramFeed ||
        (!findCommentInput(elements, params.platform, params.calibration) &&
          !findCalibratedElement(elements, params.platform, 'commentButton', COMMENT_BUTTON_PATTERNS, params.calibration) &&
          !hasDirectPostUrl)
      ) {
        if (
          onInstagramFeed &&
          stepDelayMs > 0 &&
          elements.some((el) => IN_PROGRESS_UPLOAD_PATTERN.test(elementHaystack(el)))
        ) {
          await waitAtLeast(6000, params.signal)
        }
        const profileTab = findProfileTab(elements, params.platform, params.calibration)
        if (profileTab) {
          const tapProfile = await tapElement(params.serial, profileTab, params.signal)
          if (!tapProfile.isError) {
            await stepPause(params.signal)
            elements = await inspectScreen(params.serial, params.signal)
            const mismatch = detectAccountMismatch(elements, params.expectedUsername)
            if (mismatch) {
              return withCommentScreenshot(
                'failed',
                'comment_account_mismatch',
                `Profil aktif @${mismatch} tidak cocok dengan @${params.expectedUsername} saat membuka komentar`,
              )
            }
            if (params.platform === 'instagram') {
              const reelsTab = elements.find(
                (el) =>
                  isTappable(el) &&
                  /profile_tab_icon_view/i.test(el.identifier) &&
                  /^reels?$/i.test(el.label.trim() || el.text.trim()) &&
                  el.selected !== true,
              )
              if (reelsTab) {
                await tapElement(params.serial, reelsTab, params.signal).catch(() => {})
                await stepPause(params.signal)
                elements = await inspectScreen(params.serial, params.signal)
              }
            }
            const firstPost = findProfilePostTile(elements)
            if (firstPost) {
              const tapPost = await tapElement(params.serial, firstPost, params.signal)
              if (!tapPost.isError) {
                await stepPause(params.signal)
                elements = await inspectScreen(params.serial, params.signal)
              }
            }
          }
        }
      }

      if (!findCommentInput(elements, params.platform, params.calibration)) {
        const commentBtn = findCalibratedElement(
          elements,
          params.platform,
          'commentButton',
          COMMENT_BUTTON_PATTERNS,
          params.calibration,
        )
        if (!commentBtn) {
          return withCommentScreenshot(
            'failed',
            'comment_button_not_found',
            'Tombol komentar tidak ditemukan pada postingan di HP',
          )
        }
        const tapComment = await tapElement(params.serial, commentBtn, params.signal)
        if (tapComment.isError) {
          return withCommentScreenshot(
            'failed',
            'comment_open_failed',
            'Gagal membuka kolom komentar pada postingan di HP',
          )
        }
        await stepPause(params.signal)
        elements = await inspectScreen(params.serial, params.signal)
        elements = await dismissBlockingPopupIfNeeded(
          params.serial,
          elements,
          commentInputPatterns,
          params.signal,
          params.platform,
          params.calibration,
        )
      }

      const commentInput = findCommentInput(elements, params.platform, params.calibration)
      if (!commentInput) {
        return withCommentScreenshot(
          'failed',
          'comment_input_not_found',
          'Kolom input komentar tidak ditemukan di HP',
        )
      }
      const focusTap = await tapElement(params.serial, commentInput, params.signal)
      if (focusTap.isError) {
        return withCommentScreenshot(
          'failed',
          'comment_focus_failed',
          'Gagal memfokuskan kolom komentar di HP',
        )
      }

      const typeRes = await invokeTool(
        params.serial,
        'mobile_type_keys',
        { text: params.commentText, submit: false },
        params.signal,
      )
      if (typeRes.isError) {
        return withCommentScreenshot(
          'failed',
          'comment_type_failed',
          'Gagal mengetik komentar link affiliate di HP',
        )
      }
      await stepPause(params.signal)
      elements = await inspectScreen(params.serial, params.signal)

      const sendBtn = findCommentSendButton(elements, params.platform, params.calibration)
      if (!sendBtn) {
        return withCommentScreenshot(
          'failed',
          'comment_send_not_found',
          'Tombol kirim komentar tidak ditemukan sebelum komentar dikirim',
        )
      }

      commentSendTapped = true
      const sendTap = await tapElement(params.serial, sendBtn, params.signal)
      if (sendTap.isError) {
        return withCommentScreenshot(
          'uncertain',
          'comment_outcome_uncertain',
          'Tombol kirim komentar sudah disentuh namun respons HP belum pasti — cek kolom komentar sebelum kirim ulang',
        )
      }

      await stepPause(params.signal)
      return {
        status: 'posted',
        commentUrl: params.targetPostUrl,
        commentedAt: new Date().toISOString(),
      }
    } catch (error) {
      if (commentSendTapped) {
        return withCommentScreenshot(
          'uncertain',
          'comment_outcome_uncertain',
          sanitizeErrorMessage(
            error,
            'Koneksi terputus setelah tombol kirim komentar disentuh — cek kolom komentar di HP',
          ),
        )
      }
      return withCommentScreenshot(
        'failed',
        'comment_ui_error',
        sanitizeErrorMessage(error, 'Gagal menjalankan alur komentar otomatis di HP'),
      )
    }
  }

  return async (job, staged, signal, flow) => {
    const calibration = options?.getCalibration?.()
    let publishTapped = false
    const trace: string[] = []
    const withScreenshot = async (
      outcome: 'failed' | 'uncertain',
      failureCode: string,
      failureMessage: string,
    ): Promise<PlatformUploadResult> => {
      const failureScreenshot = await captureFailureScreenshot(job.deviceSerial)
      if (outcome === 'failed' && stepDelayMs > 0) {
        // Background heavy apps (e.g. Shopee Live) after capturing the failure screenshot
        // so the device stays responsive for subsequent scheduled uploads.
        await resetToHomeScreen(job.deviceSerial, signal)
      }
      const tracedMessage =
        trace.length > 0 ? `${failureMessage} [${trace.slice(-8).join(' -> ')}]` : failureMessage
      return {
        outcome,
        failureCode,
        failureMessage: tracedMessage,
        ...(failureScreenshot ? { failureScreenshot } : {}),
      }
    }
    try {
      signal?.throwIfAborted()
      const canUseFlow =
        options?.prepareUploadWithFlow !== undefined &&
        (job.jobKind ?? 'content_upload') === 'content_upload' &&
        uploadKindFor(staged.items.map((item) => item.kind)) ===
          (flow?.steps.some((step) => step.action.do === 'pick_photos') ? 'upload_photos' : 'upload_post')
      if (flow?.rehearsal && !canUseFlow) {
        // Checked first: every path below this line may publish for real.
        return {
          outcome: 'failed',
          failureCode: 'rehearsal_not_possible',
          failureMessage: 'Langkah ini tidak cocok dengan media kontennya',
        }
      }
      if (job.jobKind === 'tiktok_cart') {
        const appsResult = await listInstalledApps(job.deviceSerial, signal)
        if (appsResult.isError) {
          return withScreenshot(
            'failed',
            'list_apps_failed',
            'Gagal memeriksa aplikasi TikTok pada perangkat HP',
          )
        }
        const installed = parseInstalledPackages(extractResultText(appsResult))
        const packageName = resolvePlatformPackages('tiktok', calibration).find((candidate) =>
          installed.has(candidate),
        )
        if (!packageName) {
          return withScreenshot(
            'failed',
            'app_not_installed',
            `Aplikasi TikTok belum terpasang di perangkat ${job.deviceName}`,
          )
        }
        const targetUrl = job.targetPostUrl?.trim()
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return {
            outcome: 'failed',
            failureCode: 'missing_post_url',
            failureMessage: 'Link postingan TikTok tidak valid untuk pasang keranjang susulan',
          }
        }
        const activeAccount = await confirmActiveAccount(job, packageName, calibration, signal)
        if (!activeAccount.ok) {
          return withScreenshot('failed', activeAccount.failureCode, activeAccount.failureMessage)
        }
        const openRes = await invokeTool(
          job.deviceSerial,
          'mobile_open_url',
          { url: targetUrl },
          signal,
        )
        if (openRes.isError) {
          const fallbackLaunch = await invokeTool(
            job.deviceSerial,
            'mobile_launch_app',
            { packageName },
            signal,
          )
          if (fallbackLaunch.isError) {
            return withScreenshot(
              'failed',
              'app_launch_failed',
              'Gagal membuka video TikTok target di HP',
            )
          }
        }
        await stepPause(signal)

        const cartMorePatterns = resolveRolePatterns('tiktok', 'cartMoreMenu', MORE_MENU_PATTERNS, calibration)
        const cartEditPatterns = resolveRolePatterns('tiktok', 'cartEdit', EDIT_OR_ADD_LINK_PATTERNS, calibration)

        let elements = await inspectScreen(job.deviceSerial, signal)
        elements = await dismissBlockingPopupIfNeeded(
          job.deviceSerial,
          elements,
          [...cartMorePatterns, ...cartEditPatterns],
          signal,
          'tiktok',
          calibration,
        )
        if (detectLoginWall(elements, [...cartMorePatterns, ...cartEditPatterns])) {
          return withScreenshot(
            'failed',
            'login_required',
            `Aplikasi TikTok belum login untuk akun @${job.expectedUsername}`,
          )
        }
        const cartAccountCheck = await ensureTargetAccountActive(
          job.deviceSerial,
          job.expectedUsername,
          elements,
          signal,
          'tiktok',
          calibration,
        )
        if (!cartAccountCheck.ok) {
          return withScreenshot(
            'failed',
            'account_switch_failed',
            `Gagal pindah profil ke @${job.expectedUsername} (masih aktif @${cartAccountCheck.mismatchedHandle}) — pastikan akun sudah login di Slot HP`,
          )
        }
        elements = cartAccountCheck.elements
        if (cartAccountCheck.switched) {
          await invokeTool(job.deviceSerial, 'mobile_open_url', { url: targetUrl }, signal)
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
        }

        let editEntry = findCalibratedElement(
          elements,
          'tiktok',
          'cartEdit',
          EDIT_OR_ADD_LINK_PATTERNS,
          calibration,
        )
        if (!editEntry) {
          const moreBtn = findCalibratedElement(
            elements,
            'tiktok',
            'cartMoreMenu',
            MORE_MENU_PATTERNS,
            calibration,
          )
          if (moreBtn) {
            const tapMore = await tapElement(job.deviceSerial, moreBtn, signal)
            if (tapMore.isError) {
              return withScreenshot('failed', 'cart_menu_failed', 'Gagal membuka menu video TikTok')
            }
            await stepPause(signal)
            elements = await inspectScreen(job.deviceSerial, signal)
            editEntry = findCalibratedElement(
              elements,
              'tiktok',
              'cartEdit',
              EDIT_OR_ADD_LINK_PATTERNS,
              calibration,
            )
          }
        }
        if (!editEntry) {
          return withScreenshot(
            'failed',
            'cart_edit_not_found',
            'Menu tambah produk / edit postingan TikTok tidak ditemukan di layar HP',
          )
        }
        const tapEdit = await tapElement(job.deviceSerial, editEntry, signal)
        if (tapEdit.isError) {
          return withScreenshot('failed', 'cart_edit_tap_failed', 'Gagal membuka menu tambah keranjang TikTok')
        }
        await stepPause(signal)
        elements = await inspectScreen(job.deviceSerial, signal)

        // When Edit Post opens an intermediate form, follow the dedicated "Add product link" entry first.
        const addProductLinkBtn = findCalibratedElement(
          elements,
          'tiktok',
          'cartAddLink',
          ADD_PRODUCT_LINK_PATTERNS,
          calibration,
        )
        if (addProductLinkBtn) {
          const tapAddLink = await tapElement(job.deviceSerial, addProductLinkBtn, signal)
          if (tapAddLink.isError) {
            return withScreenshot(
              'failed',
              'cart_add_link_tap_failed',
              'Gagal membuka daftar produk keranjang TikTok',
            )
          }
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
        }

        // Every product must be selected by name before Save: saving without it would report a
        // cart that was never attached.
        const cartProductNames = job.productNames.map((name) => name.trim()).filter(Boolean)
        if (cartProductNames.length === 0) {
          return withScreenshot(
            'failed',
            'cart_product_missing',
            'Tidak ada produk yang bisa dipasang ke keranjang TikTok',
          )
        }
        for (const productName of cartProductNames) {
          const findProductRow = (list: readonly ScreenElement[]) =>
            list.find(
              (el) =>
                isTappable(el) &&
                !/edittext/i.test(el.type) &&
                `${el.text} ${el.label}`.toLowerCase().includes(productName.toLowerCase()),
            )
          let productRow = findProductRow(elements)
          if (!productRow) {
            const addEntry = findElement(elements, [/\b(product|produk|tambah|add)\b/])
            if (addEntry) {
              const tapEntry = await tapElement(job.deviceSerial, addEntry, signal)
              if (!tapEntry.isError) {
                await stepPause(signal)
                elements = await inspectScreen(job.deviceSerial, signal)
                productRow = findProductRow(elements)
              }
            }
          }
          const tapProduct = productRow ? await tapElement(job.deviceSerial, productRow, signal) : null
          if (!tapProduct || tapProduct.isError) {
            return withScreenshot(
              'failed',
              'cart_product_not_found',
              `Produk "${productName}" tidak ditemukan di etalase TikTok — keranjang belum disimpan`,
            )
          }
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
        }

        const saveBtn = findCalibratedElement(
          elements,
          'tiktok',
          'cartSave',
          CART_SAVE_PATTERNS,
          calibration,
        )
        if (!saveBtn) {
          return withScreenshot(
            'failed',
            'cart_save_not_found',
            'Tombol simpan keranjang TikTok tidak ditemukan sebelum disimpan',
          )
        }
        publishTapped = true
        const tapSave = await tapElement(job.deviceSerial, saveBtn, signal)
        if (tapSave.isError) {
          return withScreenshot(
            'uncertain',
            'cart_outcome_uncertain',
            'Tombol simpan keranjang sudah disentuh tetapi status akhir belum terkonfirmasi di HP',
          )
        }
        await stepPause(signal)
        elements = await inspectScreen(job.deviceSerial, signal)
        if (elements.some((el) => UPLOAD_ERROR_PATTERNS.some((p) => p.test(elementHaystack(el))))) {
          return withScreenshot(
            'uncertain',
            'cart_outcome_uncertain',
            'TikTok melaporkan kendala setelah keranjang disimpan — periksa video di HP sebelum mengulang',
          )
        }
        await resetToHomeScreen(job.deviceSerial, signal)
        return {
          outcome: 'published',
          publishedUrl: targetUrl,
          publishedAt: new Date().toISOString(),
        }
      }

      if (job.jobKind === 'mobile_comment') {
        if (job.platform !== 'facebook' && job.platform !== 'instagram') {
          return {
            outcome: 'failed',
            failureCode: 'comment_platform_unsupported',
            failureMessage: `Otomasi komentar HP hanya mendukung Facebook dan Instagram (bukan ${job.platform})`,
          }
        }
        const targetUrl = job.targetPostUrl?.trim()
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          return {
            outcome: 'failed',
            failureCode: 'missing_post_url',
            failureMessage: 'Link postingan tujuan tidak valid untuk komentar otomatis',
          }
        }
        const commentBody = job.commentText?.trim() ?? ''
        if (!commentBody) {
          return {
            outcome: 'failed',
            failureCode: 'empty_comment',
            failureMessage: 'Teks komentar link affiliate kosong',
          }
        }
        const appsResult = await listInstalledApps(job.deviceSerial, signal)
        if (appsResult.isError) {
          return withScreenshot(
            'failed',
            'list_apps_failed',
            `Gagal memeriksa aplikasi ${job.platform} pada perangkat HP`,
          )
        }
        const installed = parseInstalledPackages(extractResultText(appsResult))
        const packageName = resolvePlatformPackages(job.platform, calibration).find((candidate) =>
          installed.has(candidate),
        )
        if (!packageName) {
          return withScreenshot(
            'failed',
            'app_not_installed',
            `Aplikasi ${job.platform} belum terpasang di perangkat ${job.deviceName}`,
          )
        }
        const activeAccount = await confirmActiveAccount(job, packageName, calibration, signal)
        if (!activeAccount.ok) {
          return withScreenshot('failed', activeAccount.failureCode, activeAccount.failureMessage)
        }
        const openRes = await invokeTool(
          job.deviceSerial,
          'mobile_open_url',
          { url: targetUrl },
          signal,
        )
        if (openRes.isError) {
          const fallbackLaunch = await invokeTool(
            job.deviceSerial,
            'mobile_launch_app',
            { packageName },
            signal,
          )
          if (fallbackLaunch.isError) {
            return withScreenshot(
              'failed',
              'app_launch_failed',
              `Gagal membuka postingan ${job.platform} di HP`,
            )
          }
        }
        await stepPause(signal)

        const commentInputPatterns = resolveRolePatterns(
          job.platform,
          'commentInput',
          COMMENT_INPUT_PATTERNS,
          calibration,
        )
        const commentButtonPatterns = resolveRolePatterns(
          job.platform,
          'commentButton',
          COMMENT_BUTTON_PATTERNS,
          calibration,
        )
        let elements = await inspectScreen(job.deviceSerial, signal)
        elements = await dismissBlockingPopupIfNeeded(
          job.deviceSerial,
          elements,
          [...commentInputPatterns, ...commentButtonPatterns],
          signal,
          job.platform,
          calibration,
        )
        if (detectLoginWall(elements, [...commentInputPatterns, ...commentButtonPatterns])) {
          return withScreenshot(
            'failed',
            'login_required',
            `Aplikasi ${job.platform} belum login untuk akun @${job.expectedUsername}`,
          )
        }
        const commentAccountCheck = await ensureTargetAccountActive(
          job.deviceSerial,
          job.expectedUsername,
          elements,
          signal,
          job.platform,
          calibration,
        )
        if (!commentAccountCheck.ok) {
          return withScreenshot(
            'failed',
            'account_switch_failed',
            `Gagal pindah profil ke @${job.expectedUsername} (masih aktif @${commentAccountCheck.mismatchedHandle}) — pastikan akun sudah login di Slot HP`,
          )
        }
        elements = commentAccountCheck.elements
        if (commentAccountCheck.switched) {
          await invokeTool(job.deviceSerial, 'mobile_open_url', { url: targetUrl }, signal)
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
        }

        const commentResult = await postSelfCommentOnPost({
          serial: job.deviceSerial,
          platform: job.platform,
          expectedUsername: job.expectedUsername,
          targetPostUrl: targetUrl,
          commentText: commentBody,
          currentElements: elements,
          reopenUrlFirst: false,
          calibration,
          signal,
        })
        await resetToHomeScreen(job.deviceSerial, signal)
        if (commentResult.status === 'posted') {
          return {
            outcome: 'published',
            publishedUrl: commentResult.commentUrl ?? targetUrl,
            publishedAt: commentResult.commentedAt ?? new Date().toISOString(),
          }
        }
        return {
          outcome: commentResult.status === 'uncertain' ? 'uncertain' : 'failed',
          failureCode:
            commentResult.failureCode ??
            (commentResult.status === 'uncertain' ? 'comment_outcome_uncertain' : 'comment_failed'),
          failureMessage:
            commentResult.failureMessage ?? 'Gagal mengirim komentar otomatis di HP',
          ...(commentResult.failureScreenshot
            ? { failureScreenshot: commentResult.failureScreenshot }
            : {}),
        }
      }

      if (staged.items.length === 0) {
        return {
          outcome: 'failed',
          failureCode: 'media_empty',
          failureMessage: 'Tidak ada file media yang siap diunggah ke perangkat HP',
        }
      }
      if (staged.items.length > 1 && !(flow && canUseFlow)) {
        // The built-in steps select exactly one file; continuing would publish only the first slide.
        return {
          outcome: 'failed',
          failureCode: 'carousel_not_supported',
          failureMessage: `Carousel (${staged.items.length} media) belum dikalibrasi di HP ini — terbitkan manual atau lewat Buffer`,
        }
      }
      const isPhoto = staged.items[0].kind === 'photo'

      const appsResult = await listInstalledApps(job.deviceSerial, signal)
      if (appsResult.isError) {
        return withScreenshot(
          'failed',
          'list_apps_failed',
          'Gagal memeriksa daftar aplikasi yang terpasang di HP',
        )
      }
      const installed = parseInstalledPackages(extractResultText(appsResult))
      const packageName = resolvePlatformPackages(job.platform, calibration).find((candidate) =>
        installed.has(candidate),
      )
      if (!packageName) {
        return withScreenshot(
          'failed',
          'app_not_installed',
          `Aplikasi ${job.platform} belum terpasang di perangkat ${job.deviceName}`,
        )
      }

      if (job.caption.trim().length > 0) {
        await invokeTool(job.deviceSerial, 'mobile_clipboard', { text: job.caption }, signal).catch(
          () => {},
        )
      }

      // Practice only learns where the buttons are and never publishes, so any signed-in account will do.
      const anyAccount = flow?.rehearsal === true
      if (!anyAccount) {
        const activeAccount = await confirmActiveAccount(job, packageName, calibration, signal)
        if (!activeAccount.ok) {
          return withScreenshot('failed', activeAccount.failureCode, activeAccount.failureMessage)
        }
      }
      if (stepDelayMs > 0) {
        // Force-stop any stale cached activity (e.g. half-finished Gallery/Editor)
        // so the app starts cleanly on Home and reloads freshly scanned MediaStore files.
        await invokeTool(job.deviceSerial, 'mobile_terminate_app', { packageName }, signal).catch(() => {})
        await delay(800, signal)
      }

      const launchResult = await invokeTool(
        job.deviceSerial,
        'mobile_launch_app',
        { packageName },
        signal,
      )
      if (launchResult.isError) {
        return withScreenshot(
          'failed',
          'app_launch_failed',
          `Gagal membuka aplikasi ${packageName} di HP`,
        )
      }
      await waitAtLeast(job.platform === 'tiktok' || job.platform === 'shopee' ? 4500 : 3000, signal)

      // Shopee may start in a live stream that cannot be read; one BACK leads to its home screen.
      const leaveLiveStream =
        job.platform === 'shopee'
          ? async (attempt: number) => {
              if (attempt === 0) {
                await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
              }
              await (stepDelayMs > 0 ? waitAtLeast(2500, signal) : stepPause(signal))
            }
          : undefined
      let elements = await inspectScreen(job.deviceSerial, signal, leaveLiveStream)
      if (detectScreenLocked(elements)) {
        return withScreenshot(
          'failed',
          'device_screen_locked',
          'Layar HP terkunci atau dalam mode Always-On Display — matikan kunci layar atau aktifkan Tetap Terjaga di Opsi Pengembang',
        )
      }
      for (let popupAttempt = 0; popupAttempt < 2; popupAttempt += 1) {
        if (!elements.some((el) => /popup_banner_image/i.test(el.identifier))) break
        await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
        await (stepDelayMs > 0 ? waitAtLeast(1500, signal) : stepPause(signal))
        elements = await inspectScreen(job.deviceSerial, signal)
      }
      if (
        job.platform === 'tiktok' &&
        stepDelayMs > 0 &&
        !elements.some(
          (el) =>
            isTappable(el) &&
            (/com\.ss\.android\.ugc\.trill:id\/osa\b/i.test(el.identifier) ||
              /^(?:buat|create)$/i.test(el.label.trim()) ||
              /^(?:buat|create)$/i.test(el.text.trim())),
        )
      ) {
        await waitAtLeast(2500, signal)
        elements = await inspectScreen(job.deviceSerial, signal)
      }
      if (job.platform === 'shopee' && stepDelayMs > 0) {
        for (let coldAttempt = 0; coldAttempt < 2; coldAttempt += 1) {
          const hasShopeeEntry = elements.some(
            (el) =>
              isTappable(el) &&
              (/tab_bar_button_video_and_live|click\s+top\s+right\s+create\s+icon/i.test(
                `${el.label} ${el.identifier}`,
              ) ||
                /^live\s*&\s*video$/i.test(el.text.trim() || el.label.trim())),
          )
          if (hasShopeeEntry) break
          if (elements.some((el) => /popup_banner_image/i.test(el.identifier))) {
            await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
          }
          await waitAtLeast(3000, signal)
          elements = await inspectScreen(job.deviceSerial, signal)
        }
      }
      const createPatterns = resolveRolePatterns(
        job.platform,
        'create',
        CREATE_PATTERNS[job.platform],
        calibration,
      )
      const galleryPatterns = resolveRolePatterns(
        job.platform,
        'gallery',
        GALLERY_ENTRY_PATTERNS,
        calibration,
      )
      const nextPatterns = resolveRolePatterns(job.platform, 'next', NEXT_PATTERNS, calibration)
      const publishPatterns = resolveRolePatterns(
        job.platform,
        'publish',
        defaultPublishPatterns(job.platform),
        calibration,
      )
      elements = await dismissBlockingPopupIfNeeded(
        job.deviceSerial,
        elements,
        createPatterns,
        signal,
        job.platform,
        calibration,
      )
      if (detectLoginWall(elements, createPatterns)) {
        return withScreenshot(
          'failed',
          'login_required',
          anyAccount
            ? `Aplikasi ${job.platform} di HP ini belum login. Login dulu di HP, lalu coba lagi`
            : `Aplikasi ${job.platform} belum login untuk akun @${job.expectedUsername}`,
        )
      }
      const accountCheck = anyAccount
        ? ({ ok: true, elements } as const)
        : await ensureTargetAccountActive(
            job.deviceSerial,
            job.expectedUsername,
            elements,
            signal,
            job.platform,
            calibration,
          )
      if (!accountCheck.ok) {
        return withScreenshot(
          'failed',
          'account_switch_failed',
          `Gagal pindah profil ke @${job.expectedUsername} (masih aktif @${accountCheck.mismatchedHandle}) — pastikan akun sudah login di Slot HP`,
        )
      }
      elements = await dismissBlockingPopupIfNeeded(
        job.deviceSerial,
        accountCheck.elements,
        createPatterns,
        signal,
        job.platform,
        calibration,
      )

      const platformBehavior = calibration?.platforms?.[job.platform]?.behavior
      const allowDumpUiRecoverySwipe = platformBehavior?.dumpUiRecoverySwipe ?? true
      /** Presses the publish button once and works out what became of the post. */
      const publishAndConfirm = async (
        publishButton: ScreenElement,
        cartAttached: boolean,
        isPublishVisible = (list: readonly ScreenElement[]) =>
          Boolean(findPublishButton(list, job.platform, calibration)),
      ): Promise<PlatformUploadResult> => {
        const pubCoord =
          publishButton.x !== undefined && publishButton.y !== undefined
            ? `@${publishButton.x},${publishButton.y}`
            : ''

        // Irreversible side-effect boundary: once this tap is dispatched, never classify as retryable failure.
        publishTapped = true
        const { result: publishTap, modeTag } = await tapPublishButton(
          job.deviceSerial,
          publishButton,
          platformBehavior,
          signal,
        )
        trace.push(
          `publish:${publishButton.identifier || publishButton.text || publishButton.label}${pubCoord}${modeTag}`,
        )
        if (publishTap.isError) {
          return withScreenshot(
            'uncertain',
            'publish_outcome_uncertain',
            'Tombol terbitkan sudah disentuh namun respons HP tidak pasti — cek aplikasi di HP sebelum kirim ulang',
          )
        }

        const configuredPostWaitMs =
          platformBehavior?.postPublishWaitMs ?? (job.platform === 'shopee' ? 3500 : undefined)
        if (configuredPostWaitMs !== undefined && stepDelayMs > 0) {
          await waitAtLeast(configuredPostWaitMs, signal)
        } else {
          await stepPause(signal)
        }
        const shopeePostPublishDumpRecovery =
          job.platform === 'shopee' && allowDumpUiRecoverySwipe
            ? async (attempt: number) => {
                trace.push(`shopee_post_publish_escape:swipe_${attempt + 1}`)
                await invokeTool(
                  job.deviceSerial,
                  'mobile_swipe_on_screen',
                  { direction: 'up' },
                  signal,
                ).catch(() => {})
                await (stepDelayMs > 0 ? waitAtLeast(2000, signal) : stepPause(signal))
              }
            : undefined
        let afterElements = await inspectScreen(job.deviceSerial, signal, shopeePostPublishDumpRecovery)
        if (
          job.platform === 'instagram' &&
          !afterElements.some((element) => IN_PROGRESS_UPLOAD_PATTERN.test(elementHaystack(element))) &&
          !afterElements.some((element) =>
            /com\.instagram\.android:id\/(?:feed_tab|clips_tab|profile_tab|search_tab|clips_viewer_view_pager)\b/i.test(
              element.identifier,
            ),
          )
        ) {
          const finalShareBtn = afterElements.find(
            (element) =>
              isTappable(element) &&
              !/save_draft|row_feed_button_share|direct_share|clips_ufi|ufi_/i.test(element.identifier) &&
              /^(?:share|bagikan|terbitkan)$/i.test(element.text.trim() || element.label.trim()),
          )
          if (finalShareBtn) {
            const shareTap = await tapElement(job.deviceSerial, finalShareBtn, signal)
            if (shareTap.isError) {
              return withScreenshot(
                'uncertain',
                'publish_outcome_uncertain',
                'Tombol lanjut terbitkan Instagram sudah disentuh namun konfirmasi Share akhir gagal ditekan — cek profil HP sebelum kirim ulang',
              )
            }
            await stepPause(signal)
            afterElements = await inspectScreen(job.deviceSerial, signal)
          }
        }
        if (afterElements.some((element) => UPLOAD_ERROR_PATTERNS.some((p) => p.test(elementHaystack(element))))) {
          return withScreenshot(
            'uncertain',
            'publish_outcome_uncertain',
            'Aplikasi melaporkan kendala setelah tombol terbitkan ditekan — periksa profil HP sebelum kirim ulang',
          )
        }

        let confirmedBySignal = afterElements.some((element) =>
          SUCCESS_PATTERNS.some((p) => p.test(elementHaystack(element))),
        )
        let publishStillVisible = isPublishVisible(afterElements)
        const configuredRecheckMs =
          platformBehavior?.postPublishRecheckWaitMs ?? (job.platform === 'shopee' ? 2500 : undefined)
        if (configuredRecheckMs !== undefined && stepDelayMs > 0 && !confirmedBySignal && publishStillVisible) {
          await waitAtLeast(configuredRecheckMs, signal)
          afterElements = await inspectScreen(job.deviceSerial, signal, shopeePostPublishDumpRecovery)
          if (afterElements.some((element) => UPLOAD_ERROR_PATTERNS.some((p) => p.test(elementHaystack(element))))) {
            return withScreenshot(
              'uncertain',
              'publish_outcome_uncertain',
              'Aplikasi melaporkan kendala setelah tombol terbitkan ditekan — periksa profil HP sebelum kirim ulang',
            )
          }
          confirmedBySignal = afterElements.some((element) =>
            SUCCESS_PATTERNS.some((p) => p.test(elementHaystack(element))),
          )
          publishStillVisible = isPublishVisible(afterElements)
        }
        if (!confirmedBySignal && publishStillVisible) {
          const diag = await collectPostPublishDiagnostic(job.deviceSerial, afterElements, signal)
          if (diag) trace.push(`diag:${diag}`)
          return withScreenshot(
            'uncertain',
            'publish_outcome_uncertain',
            'Tombol terbitkan masih terlihat setelah ditekan — verifikasi status unggahan di HP',
          )
        }
        if (!confirmedBySignal) {
          const postPublishAnomaly = detectPostPublishAnomaly(
            afterElements,
            resolvePlatformPackages(job.platform, calibration),
          )
          if (postPublishAnomaly) {
            trace.push(`post_publish_guard:${postPublishAnomaly.reason}`)
            const diag = await collectPostPublishDiagnostic(job.deviceSerial, afterElements, signal)
            if (diag) trace.push(`diag:${diag}`)
            return withScreenshot(
              'uncertain',
              'publish_outcome_uncertain',
              postPublishAnomaly.message,
            )
          }
        }

        const publishedUrl = await capturePublishedPermalink(
          job.deviceSerial,
          job.platform,
          job.expectedUsername,
          afterElements,
          confirmedBySignal,
          signal,
          calibration,
        )

        let commentOutcome: PlatformSelfCommentOutcome | undefined
        const bundledComment = job.commentText?.trim() ?? ''
        if ((job.platform === 'facebook' || job.platform === 'instagram') && bundledComment.length > 0) {
          commentOutcome = await postSelfCommentOnPost({
            serial: job.deviceSerial,
            platform: job.platform,
            expectedUsername: job.expectedUsername,
            targetPostUrl: publishedUrl,
            commentText: bundledComment,
            currentElements: afterElements,
            reopenUrlFirst: publishedUrl !== canonicalProfileUrl(job.platform, job.expectedUsername),
            calibration,
            signal,
          })
        }

        await resetToHomeScreen(job.deviceSerial, signal)

        return {
          outcome: 'published',
          publishedUrl,
          publishedAt: new Date().toISOString(),
          ...(cartAttached ? { cartAttached: true } : {}),
          ...(commentOutcome ? { commentOutcome } : {}),
        }
      }

      const firstFileName = staged.items[0].fileName.toLowerCase()
      if (flow && canUseFlow && options?.prepareUploadWithFlow) {
        const prepared = await options.prepareUploadWithFlow(
          job,
          staged.items.map((item) => item.fileName.toLowerCase()),
          flow,
          signal,
        )
        const { publishButton } = prepared
        const outcome: MobileFlowOutcome =
          flow.rehearsal && prepared.outcome.ok
            ? // The filled composer is what a person looks at before trusting this flow.
              { ...prepared.outcome, screenshot: await captureFailureScreenshot(job.deviceSerial) }
            : prepared.outcome
        flow.onPrepared?.(outcome)
        if (flow.rehearsal) {
          await invokeTool(job.deviceSerial, 'mobile_terminate_app', { packageName }, signal).catch(() => {})
          await resetToHomeScreen(job.deviceSerial, signal)
          return {
            outcome: 'failed',
            failureCode: 'rehearsal_only',
            failureMessage: 'Uji alur selesai tanpa menerbitkan apa pun',
          }
        }
        if (outcome.ok && publishButton) {
          trace.push('flow:ok')
          const cartAttached = flowNeedsProducts(job.platform) && job.productNames.length > 0
          return await publishAndConfirm(publishButton, cartAttached, (list) =>
            Boolean(prepared.findPublishButton(list)),
          )
        }
        trace.push(`flow_stopped:${outcome.failedStepId ?? 'unknown'}`)
        if (!outcome.stepFault) {
          return withScreenshot('failed', 'mobile_ui_error', outcome.message ?? 'Alur upload HP terhenti')
        }
        if (staged.items.length > 1) {
          return withScreenshot('failed', 'flow_step_failed', outcome.message ?? 'Langkah upload foto tidak cocok lagi')
        }
        // Nothing was published yet, so the built-in steps may still finish this upload.
        await invokeTool(job.deviceSerial, 'mobile_terminate_app', { packageName }, signal).catch(() => {})
        await waitAtLeast(800, signal)
        await invokeTool(job.deviceSerial, 'mobile_launch_app', { packageName }, signal)
        await waitAtLeast(4500, signal)
        elements = await dismissBlockingPopupIfNeeded(
          job.deviceSerial,
          await inspectScreen(job.deviceSerial, signal),
          createPatterns,
          signal,
          job.platform,
          calibration,
        )
      }

      const createButton = findCreateButton(elements, job.platform, calibration)
      if (!createButton) {
        return withScreenshot(
          'failed',
          'create_entry_not_found',
          `Tombol buat konten ${job.platform} tidak ditemukan di layar HP`,
        )
      }
      trace.push(`create:${createButton.label || createButton.text || createButton.identifier}`)
      const createTap = await tapElement(job.deviceSerial, createButton, signal)
      if (createTap.isError) {
        return withScreenshot(
          'failed',
          'create_tap_failed',
          'Gagal menekan tombol buat konten di HP',
        )
      }
      const tappedShopeeBottomTab =
        job.platform === 'shopee' &&
        /tab_bar_button_video_and_live|live\s*&\s*video/i.test(
          `${createButton.text} ${createButton.label} ${createButton.identifier}`,
        )
      if ((tappedShopeeBottomTab || job.platform === 'tiktok') && stepDelayMs > 0) {
        await waitAtLeast(2800, signal)
      } else {
        await stepPause(signal)
      }

      elements = await inspectScreen(
        job.deviceSerial,
        signal,
        tappedShopeeBottomTab && allowDumpUiRecoverySwipe
          ? async (attempt) => {
              if (attempt === 0) {
                trace.push('shopee_live_escape:swipe')
                await invokeTool(
                  job.deviceSerial,
                  'mobile_swipe_on_screen',
                  { direction: 'up' },
                  signal,
                ).catch(() => {})
                await (stepDelayMs > 0 ? waitAtLeast(2000, signal) : stepPause(signal))
                return
              }
              const sizeRes = await invokeTool(
                job.deviceSerial,
                'mobile_get_screen_size',
                {},
                signal,
              ).catch(() => null)
              const { width, height } = parseScreenDimensions(sizeRes ? extractResultText(sizeRes) : '')
              const x = Math.round(width * 0.936)
              const y = Math.round(height * 0.06)
              trace.push(`shopee_live_escape:top_right_create@${x},${y}`)
              await invokeTool(
                job.deviceSerial,
                'mobile_click_on_screen_at_coordinates',
                { x, y },
                signal,
              ).catch(() => {})
              await (stepDelayMs > 0 ? waitAtLeast(2500, signal) : stepPause(signal))
            }
          : undefined,
      )
      const escapedFile = firstFileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const mediaPatterns = [
        new RegExp(escapedFile),
        /\blivouupload\b/,
        /\b(media_item|gallery_item|thumbnail|video_item|photo_item|select_media)\b/,
      ]
      const isTikTokHomeBeforePicker = (list: readonly ScreenElement[]) =>
        list.some((el) => /com\.ss\.android\.ugc\.trill:id\/osa\b/i.test(el.identifier)) &&
        !findFirstGalleryVideo(list, 'tiktok', mediaPatterns, isPhoto) &&
        !findCalibratedElement(list, 'tiktok', 'gallery', GALLERY_ENTRY_PATTERNS, calibration)

      if (job.platform === 'tiktok' && isTikTokHomeBeforePicker(elements)) {
        const retryCreateButton = findCreateButton(elements, 'tiktok', calibration)
        if (retryCreateButton) {
          await tapElement(job.deviceSerial, retryCreateButton, signal).catch(() => {})
          await (stepDelayMs > 0 ? waitAtLeast(3000, signal) : stepPause(signal))
          elements = await inspectScreen(job.deviceSerial, signal)
        }
        if (isTikTokHomeBeforePicker(elements)) {
          return withScreenshot(
            'failed',
            'create_entry_not_found',
            'Tombol buat konten (+) TikTok tidak berhasil membuka pemilih media',
          )
        }
      }
      if (
        job.platform === 'shopee' &&
        !findFirstGalleryVideo(elements, 'shopee', mediaPatterns, isPhoto) &&
        !findCalibratedElement(elements, 'shopee', 'gallery', GALLERY_ENTRY_PATTERNS, calibration) &&
        !elements.some((el) => /iv_camera_content|ll_gallery_entrance/i.test(el.identifier))
      ) {
        const findShopeeTopRightCreate = (list: readonly ScreenElement[]): ScreenElement | undefined =>
          list.find(
            (el) =>
              isTappable(el) &&
              !/tab_bar_button_/i.test(el.label) &&
              (el.y ?? 0) < 1900 &&
              (/click\s+top\s+right\s+create\s+icon/i.test(el.label) ||
                /^(?:buat\s+video|create|upload|\+)$/i.test(el.text.trim() || el.label.trim())),
          )
        let topRightCreate = findShopeeTopRightCreate(elements)
        for (let retry = 0; retry < 2 && !topRightCreate; retry += 1) {
          if (elements.some((el) => /popup_banner_image/i.test(el.identifier))) {
            await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(() => {})
            await (stepDelayMs > 0 ? waitAtLeast(1500, signal) : stepPause(signal))
            elements = await inspectScreen(job.deviceSerial, signal)
            topRightCreate = findShopeeTopRightCreate(elements)
            if (topRightCreate) break
          }
          const isOnLiveAndVideo =
            elements.some((el) => /live_room_in_video_feed|dfpluginshopee7|untuk\s+anda/i.test(elementHaystack(el))) &&
            !elements.some((el) => /homepage_main_recycler|search_bar/i.test(el.identifier))
          const liveTab = elements.find(
            (el) =>
              isTappable(el) &&
              /tab_bar_button_video_and_live|live\s*&\s*video/i.test(
                `${el.text} ${el.label} ${el.identifier}`,
              ),
          )
          if (!isOnLiveAndVideo && liveTab) {
            await tapElement(job.deviceSerial, liveTab, signal).catch(() => {})
            await (stepDelayMs > 0 ? waitAtLeast(3000, signal) : stepPause(signal))
            elements = await inspectScreen(job.deviceSerial, signal)
            topRightCreate = findShopeeTopRightCreate(elements)
          } else if (stepDelayMs > 0) {
            await waitAtLeast(2000, signal)
            elements = await inspectScreen(job.deviceSerial, signal)
            topRightCreate = findShopeeTopRightCreate(elements)
          }
        }
        if (!topRightCreate) {
          if (tappedShopeeBottomTab) {
            return withScreenshot(
              'failed',
              'create_entry_not_found',
              'Ikon buat video di pojok kanan atas Shopee Live & Video tidak ditemukan',
            )
          }
        } else {
          if (topRightCreate) {
            trace.push(`topRight:${topRightCreate.label || topRightCreate.text}`)
          }
          const tapSecondCreate = await tapElement(job.deviceSerial, topRightCreate, signal)
          if (tapSecondCreate.isError) {
            return withScreenshot(
              'failed',
              'create_tap_failed',
              'Gagal menekan ikon buat Shopee Video setelah membuka tab Live & Video',
            )
          }
          if (stepDelayMs > 0) {
            await waitAtLeast(2000, signal)
          } else {
            await stepPause(signal)
          }
          elements = await inspectScreen(job.deviceSerial, signal)
          const isInShopeeUploadFlow = (list: readonly ScreenElement[]) =>
            Boolean(
              findFirstGalleryVideo(list, 'shopee', mediaPatterns, isPhoto) ||
                findCalibratedElement(list, 'shopee', 'gallery', GALLERY_ENTRY_PATTERNS, calibration) ||
                list.some((el) => /iv_camera_content|ll_gallery_entrance/i.test(el.identifier)),
            )
          if (!isInShopeeUploadFlow(elements)) {
            const retryTopRight = findShopeeTopRightCreate(elements)
            if (retryTopRight) {
              await tapElement(job.deviceSerial, retryTopRight, signal).catch(() => {})
            }
            if (stepDelayMs > 0) {
              await waitAtLeast(2000, signal)
            } else {
              await stepPause(signal)
            }
            elements = await inspectScreen(job.deviceSerial, signal)
          }
          if (
            tappedShopeeBottomTab &&
            elements.some((el) => /live_room_in_video_feed|homepage_main_recycler/i.test(el.identifier)) &&
            !elements.some((el) =>
              /iv_camera_content|ll_gallery_entrance|btn_post|et_caption|add_product_panel_view/i.test(
                el.identifier,
              ),
            )
          ) {
            return withScreenshot(
              'failed',
              'create_entry_not_found',
              'Ikon buat video Shopee tidak membuka kamera/galeri dari Live & Video',
            )
          }
        }
      }
      if (job.platform === 'instagram' && !isPhoto) {
        const reelModeButton = elements.find(
          (element) =>
            isTappable(element) && /com\.instagram\.android:id\/cam_dest_clips\b/i.test(element.identifier),
        )
        if (reelModeButton) {
          await tapElement(job.deviceSerial, reelModeButton, signal).catch(() => {})
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
          elements = await dismissKnownOverlayIfPresent(job.deviceSerial, elements, 'instagram', signal)
        }
      }
      elements = await dismissBlockingPopupIfNeeded(
        job.deviceSerial,
        elements,
        [...mediaPatterns, ...galleryPatterns, ...publishPatterns],
        signal,
        job.platform,
        calibration,
      )

      if (job.platform === 'tiktok') {
        const galleryCandidates = elements.filter(
          (el) =>
            // The Videos tab would hide the staged photo and leave an unrelated clip first.
            !(isPhoto && /^videos?$/i.test(el.text.trim() || el.label.trim())) &&
            !/long_press_layout/i.test(el.identifier) &&
            !((el.width ?? 0) >= 900 && (el.height ?? 0) >= 1000),
        )
        const galleryEntry = findCalibratedElement(
          galleryCandidates,
          'tiktok',
          'gallery',
          GALLERY_ENTRY_PATTERNS,
          calibration,
        )
        if (galleryEntry && galleryEntry.selected !== true) {
          trace.push(`gallery:${galleryEntry.label || galleryEntry.text}`)
          const galleryTap = await tapElement(job.deviceSerial, galleryEntry, signal)
          if (galleryTap.isError) {
            return withScreenshot(
              'failed',
              'gallery_open_failed',
              'Gagal membuka pemilih galeri di HP',
            )
          }
          if (stepDelayMs > 0) {
            await waitAtLeast(1500, signal)
          } else {
            await stepPause(signal)
          }
          elements = await inspectScreen(job.deviceSerial, signal)
        }
      }

      if (
        job.platform === 'shopee' &&
        !isPhoto &&
        elements.some(
          (el) =>
            /com\.shopee\.id:id\/(?:ll_check|iv_picture|tv_pick_next|tv_pick_top_next)\b/i.test(el.identifier) ||
            /^semua$/i.test(el.text.trim() || el.label.trim()),
        )
      ) {
        const videoTab = elements.find(
          (el) =>
            isTappable(el) &&
            /^video$/i.test(el.text.trim() || el.label.trim()) &&
            (el.y ?? 0) < 450 &&
            el.selected !== true,
        )
        if (videoTab) {
          await tapElement(job.deviceSerial, videoTab, signal).catch(() => {})
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
        }
      }

      let mediaElement = findFirstGalleryVideo(elements, job.platform, mediaPatterns, isPhoto)
      if (!mediaElement && job.platform === 'instagram') {
        const recentsBtn = elements.find(
          (element) =>
            isTappable(element) &&
            (element.y ?? 0) < 500 &&
            /^(?:recents|terbaru)$/i.test(element.text.trim() || element.label.trim()),
        )
        if (recentsBtn) {
          await tapElement(job.deviceSerial, recentsBtn, signal).catch(() => {})
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
          const videosAlbum = isPhoto ? undefined : elements.find(
            (element) =>
              isTappable(element) &&
              /^(?:videos|video)$/i.test(element.text.trim() || element.label.trim()),
          )
          if (videosAlbum) {
            await tapElement(job.deviceSerial, videosAlbum, signal).catch(() => {})
            await stepPause(signal)
            elements = await inspectScreen(job.deviceSerial, signal)
          }
          mediaElement = findFirstGalleryVideo(elements, job.platform, mediaPatterns, isPhoto)
        }
      }
      if (!mediaElement) {
        const galleryEntry = findCalibratedElement(
          elements,
          job.platform,
          'gallery',
          GALLERY_ENTRY_PATTERNS,
          calibration,
        )
        if (galleryEntry) {
          const galleryTap = await tapElement(job.deviceSerial, galleryEntry, signal)
          if (galleryTap.isError) {
            return withScreenshot(
              'failed',
              'gallery_open_failed',
              'Gagal membuka pemilih galeri di HP',
            )
          }
          await stepPause(signal)
          elements = await inspectScreen(job.deviceSerial, signal)
          if (job.platform === 'shopee' && !isPhoto) {
            const videoTab = elements.find(
              (element) =>
                isTappable(element) &&
                /^video$/i.test(element.text.trim() || element.label.trim()) &&
                (element.y ?? 0) < 450 &&
                element.selected !== true,
            )
            if (videoTab) {
              await tapElement(job.deviceSerial, videoTab, signal).catch(() => {})
              await stepPause(signal)
              elements = await inspectScreen(job.deviceSerial, signal)
            }
          }
          mediaElement = findFirstGalleryVideo(elements, job.platform, mediaPatterns, isPhoto)
        }
      }

      if (!mediaElement) {
        // Facebook's composer can publish text only, so a missing file must stop the job here.
        return withScreenshot(
          'failed',
          'media_not_found',
          'File media Content tidak ditemukan di galeri HP — tidak ada yang diterbitkan',
        )
      }
      trace.push(`media:${mediaElement.identifier || mediaElement.label || mediaElement.text || 'tile'}`)
      const selectTap = await tapElement(job.deviceSerial, mediaElement, signal)
      if (selectTap.isError) {
        return withScreenshot(
          'failed',
          'media_select_failed',
          'Gagal memilih file media dari galeri HP',
        )
      }
      await (job.platform === 'tiktok' && stepDelayMs > 0 ? waitAtLeast(1800, signal) : stepPause(signal))
      elements = await inspectScreen(job.deviceSerial, signal)

      for (let step = 0; step < 5; step += 1) {
        elements = await dismissKnownOverlayIfPresent(job.deviceSerial, elements, job.platform, signal)
        elements = await dismissBlockingPopupIfNeeded(
          job.deviceSerial,
          elements,
          [...publishPatterns, ...nextPatterns],
          signal,
          job.platform,
          calibration,
        )
        if (
          findPublishButton(elements, job.platform, calibration) ||
          findCaptionField(elements, job.platform, calibration)
        ) {
          break
        }
        let nextButton = findCalibratedElement(
          elements,
          job.platform,
          'next',
          NEXT_PATTERNS,
          calibration,
        )
        if (!nextButton && stepDelayMs > 0) {
          for (let waitRetry = 0; waitRetry < 3; waitRetry += 1) {
            await waitAtLeast(3000, signal)
            elements = await inspectScreen(job.deviceSerial, signal)
            elements = await dismissKnownOverlayIfPresent(job.deviceSerial, elements, job.platform, signal)
            elements = await dismissBlockingPopupIfNeeded(
              job.deviceSerial,
              elements,
              [...publishPatterns, ...nextPatterns],
              signal,
              job.platform,
              calibration,
            )
            if (
              findPublishButton(elements, job.platform, calibration) ||
              findCaptionField(elements, job.platform, calibration)
            ) {
              break
            }
            nextButton = findCalibratedElement(
              elements,
              job.platform,
              'next',
              NEXT_PATTERNS,
              calibration,
            )
            if (nextButton) break
          }
          if (
            findPublishButton(elements, job.platform, calibration) ||
            findCaptionField(elements, job.platform, calibration)
          ) {
            break
          }
        }
        if (!nextButton) break
        trace.push(`next:${nextButton.text || nextButton.label || nextButton.identifier}`)
        const nextTap = await tapElement(job.deviceSerial, nextButton, signal)
        if (nextTap.isError) {
          return withScreenshot(
            'failed',
            'next_step_failed',
            'Gagal melanjutkan ke halaman caption di HP',
          )
        }
        await (stepDelayMs > 0 ? waitAtLeast(2500, signal) : stepPause(signal))
        elements = await inspectScreen(job.deviceSerial, signal)
      }

      elements = await dismissKnownOverlayIfPresent(job.deviceSerial, elements, job.platform, signal)

      const onComposerScreen = Boolean(
        findPublishButton(elements, job.platform, calibration) ||
          findCaptionField(elements, job.platform, calibration) ||
          (job.platform === 'shopee' &&
            elements.some((el) => /add_product_panel_view|tv_add_product_title/i.test(el.identifier))),
      )

      let cartAttached = false
      if ((job.platform === 'shopee' || job.platform === 'tiktok') && job.productNames.length > 0 && onComposerScreen) {
        trace.push(`cart:${job.productNames.length}`)
        const attachResult =
          job.platform === 'shopee'
            ? await attachShopeeProductsBeforePublish(
                job.deviceSerial,
                elements,
                job.productNames,
                calibration,
                signal,
              )
            : await attachTikTokProductsBeforePublish(
                job.deviceSerial,
                elements,
                job.productNames,
                calibration,
                signal,
              )
        if (!attachResult.ok) {
          return withScreenshot('failed', attachResult.failureCode, attachResult.failureMessage)
        }
        elements = attachResult.elements
        cartAttached = attachResult.attachedCount > 0
      }
      if (job.platform === 'shopee' && job.productNames.length > 0 && onComposerScreen && !cartAttached) {
        // ADR-0026: the Shopee cart is a hard prerequisite and cannot be added afterwards.
        return withScreenshot(
          'failed',
          'cart_attach_failed',
          'Menu Tambah Produk Shopee tidak ditemukan — video tidak diterbitkan tanpa keranjang',
        )
      }

      if (job.caption.trim().length > 0) {
        const captionField = findCaptionField(elements, job.platform, calibration)
        if (!captionField && findPublishButton(elements, job.platform, calibration)) {
          return withScreenshot(
            'failed',
            'caption_field_not_found',
            'Kolom caption tidak ditemukan di HP — konten tidak diterbitkan tanpa caption',
          )
        }
        if (captionField) {
          const preCaptionPublishY = findPublishButton(elements, job.platform, calibration)?.y
          trace.push(`caption:${captionField.identifier || captionField.type}`)
          const focusTap = await tapElement(job.deviceSerial, captionField, signal)
          if (focusTap.isError) {
            return withScreenshot(
              'failed',
              'caption_focus_failed',
              'Gagal memfokuskan kolom caption di HP',
            )
          }
          const typeRes = await invokeTool(
            job.deviceSerial,
            'mobile_type_keys',
            { text: job.caption, submit: false },
            signal,
          )
          if (typeRes.isError) {
            return withScreenshot(
              'failed',
              'caption_type_failed',
              'Gagal mengisi caption pada aplikasi HP',
            )
          }
          if (stepDelayMs > 0) {
            await delay(500, signal)
            await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(
              () => {},
            )
            await (job.platform === 'shopee' ? waitAtLeast(2000, signal) : stepPause(signal))
          } else {
            await stepPause(signal)
          }
          elements = await inspectScreen(job.deviceSerial, signal)
          const shouldBlurCaption =
            platformBehavior?.captionBlurBeforePublish ?? job.platform === 'shopee'
          if (shouldBlurCaption && stepDelayMs > 0) {
            const titleBar = elements.find(
              (el) =>
                /com\.shopee\.id\.dfpluginshopee16:id\/ll_title_layout\b/i.test(el.identifier) &&
                el.x !== undefined &&
                el.y !== undefined &&
                (el.width ?? 0) >= 400,
            )
            if (titleBar && titleBar.x !== undefined && titleBar.y !== undefined) {
              // `titleBar.x` is already the horizontal center computed by `parseCoordinates`.
              await invokeTool(
                job.deviceSerial,
                'mobile_click_on_screen_at_coordinates',
                { x: titleBar.x, y: titleBar.y },
                signal,
              ).catch(() => {})
              await waitAtLeast(1000, signal)
              elements = await inspectScreen(job.deviceSerial, signal)
            }
            const probePost = findPublishButton(elements, job.platform, calibration)
            if (probePost && probePost.y !== undefined) {
              const sizeRes = await invokeTool(
                job.deviceSerial,
                'mobile_get_screen_size',
                {},
                signal,
              ).catch(() => null)
              const { height: screenHeight } = parseScreenDimensions(
                sizeRes ? extractResultText(sizeRes) : '',
              )
              if (isBottomPublishLiftedByKeyboard(probePost.y, screenHeight, preCaptionPublishY)) {
                await invokeTool(job.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(
                  () => {},
                )
                await waitAtLeast(1800, signal)
                elements = await inspectScreen(job.deviceSerial, signal)
              }
            }
          }
        }
      }

      const publishButton = findPublishButton(elements, job.platform, calibration)
      if (!publishButton) {
        return withScreenshot(
          'failed',
          'publish_button_not_found',
          'Tombol terbitkan tidak ditemukan sebelum konten dikirim',
        )
      }
      return await publishAndConfirm(publishButton, cartAttached)
    } catch (error) {
      if (publishTapped) {
        return withScreenshot(
          'uncertain',
          'publish_outcome_uncertain',
          sanitizeErrorMessage(
            error,
            'Koneksi terputus setelah tombol terbitkan ditekan — periksa aplikasi di HP',
          ),
        )
      }
      return withScreenshot(
        'failed',
        'mobile_ui_error',
        sanitizeErrorMessage(error, 'Gagal menjalankan alur unggah di HP'),
      )
    }
  }
}

/**
 * Parse compact metric counters seen on Indonesian and English TikTok/Instagram screens:
 * - Plain integers: "850", "1234"
 * - Grouped thousands: "1.234" (ID), "1,234" (EN), "1.234.567"
 * - Compact suffixes: "1,2rb", "1.2rb", "1.2 ribu", "1.2K", "2,5jt", "2.5 juta", "2.5M"
 */
export function parseCompactMetricCount(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/\u00a0/g, ' ')
  if (!cleaned) return null
  const match = cleaned.match(
    /(?:^|[^\d.,-])(\d+(?:[.,]\d+)*)\s*(rb|ribu|jt|juta|k|m|b)?(?:\b|(?=\s|$|[^a-z]))/i,
  )
  if (!match) return null
  const numToken = match[1]
  const suffix = (match[2] ?? '').toLowerCase()
  if (!numToken) return null

  let value: number
  if (!suffix) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(numToken)) {
      value = Number(numToken.replace(/\./g, ''))
    } else if (/^\d{1,3}(?:,\d{3})+$/.test(numToken)) {
      value = Number(numToken.replace(/,/g, ''))
    } else if (/^\d+$/.test(numToken)) {
      value = Number(numToken)
    } else {
      return null
    }
  } else {
    const normalized =
      numToken.includes(',') && !numToken.includes('.')
        ? numToken.replace(',', '.')
        : numToken.replace(/,/g, '')
    const base = Number(normalized)
    if (!Number.isFinite(base) || base < 0) return null
    const multiplier =
      suffix === 'rb' || suffix === 'ribu' || suffix === 'k'
        ? 1_000
        : suffix === 'jt' || suffix === 'juta' || suffix === 'm'
          ? 1_000_000
          : suffix === 'b'
            ? 1_000_000_000
            : 1
    value = Math.round(base * multiplier)
  }

  if (!Number.isFinite(value) || value < 0 || value > 10_000_000_000) return null
  return Math.round(value)
}

export function extractLabeledCount(text: string, labelPattern: RegExp): number | null {
  const before = text.match(
    new RegExp(
      `(\\d+(?:[.,]\\d+)*\\s*(?:rb|ribu|jt|juta|k|m|b)?)\\s*(?:${labelPattern.source})`,
      'i',
    ),
  )
  if (before?.[1]) return parseCompactMetricCount(before[1])
  const after = text.match(
    new RegExp(
      `(?:${labelPattern.source})\\s*[:·\\-]?\\s*(\\d+(?:[.,]\\d+)*\\s*(?:rb|ribu|jt|juta|k|m|b)?)`,
      'i',
    ),
  )
  if (after?.[1]) return parseCompactMetricCount(after[1])
  return null
}

const PROMOTE_BANNER_PATTERN =
  /\b(belanjakan|promosikan|promote|raih\s+\d|spend\s+|boost\s+your|reach\s+\d)\b/i

/**
 * Pure extractor reading `views`, `likes`, `comments`, `shares`, and `saves` from a
 * TikTok or Instagram Accessibility/View tree without touching any interactive control.
 */
export function extractPostMetricsFromElements(
  elements: readonly ScreenElement[],
  platform: 'tiktok' | 'instagram',
  calibration?: MobileCalibrationConfig,
): SyncedPostMetrics {
  const out: SyncedPostMetrics = {}
  const viewIdPattern =
    platform === 'instagram'
      ? /(view_count|play_count|video_views|reel_views|clips_view_count|insights_view)/i
      : /(view_entrance_text|view_count|play_count|video_views|insights_view|play_num|aweme_play)/i

  const readCandidate = (element: ScreenElement): number | null =>
    parseCompactMetricCount(element.text) ??
    parseCompactMetricCount(element.label) ??
    extractLabeledCount(
      `${element.text} ${element.label}`,
      /penayangan|tayangan|views?|plays?|diputar|ditonton/,
    )

  // Zeroth pass: dynamic calibrated viewsMetric overrides take top precedence.
  const viewOverrides = compileRoleOverrideMatchers(calibration, platform, 'viewsMetric')
  if (viewOverrides.length > 0) {
    for (const matcher of viewOverrides) {
      for (const element of elements) {
        if (!matchesCompiledMatcher(element, matcher)) continue
        const count = readCandidate(element)
        if (count !== null) {
          out.views = count
          break
        }
      }
      if (out.views !== undefined) break
    }
  }

  // First pass: prefer explicit view resource IDs (e.g. TikTok `view_entrance_text`, `tv_play_count`)
  // so promotional/upsell banners appearing higher in the tree never shadow real post views.
  if (out.views === undefined) {
    for (const element of elements) {
      const id = element.identifier.toLowerCase()
      if (!viewIdPattern.test(id)) continue
      const count = readCandidate(element)
      if (count !== null) {
        out.views = count
        break
      }
    }
  }

  for (const element of elements) {
    const id = element.identifier.toLowerCase()
    const combined = `${element.text} ${element.label}`.trim()
    const isPromoBanner = PROMOTE_BANNER_PATTERN.test(combined)

    if (out.views === undefined && !isPromoBanner) {
      const count = extractLabeledCount(
        combined,
        /penayangan|tayangan|views?|plays?|diputar|ditonton/,
      )
      if (count !== null) out.views = count
    }

    if (out.likes === undefined && !isPromoBanner) {
      if (/(like_count|digg_count|row_feed_button_like)/i.test(id)) {
        const count = readCandidate(element)
        if (count !== null) out.likes = count
      } else {
        const count = extractLabeledCount(combined, /suka|likes?/)
        if (count !== null) out.likes = count
      }
    }

    if (out.comments === undefined && !isPromoBanner) {
      if (/(comment_count|row_feed_button_comment)/i.test(id)) {
        const count = readCandidate(element)
        if (count !== null) out.comments = count
      } else {
        const count = extractLabeledCount(combined, /komentar|comments?/)
        if (count !== null) out.comments = count
      }
    }

    if (out.shares === undefined && !isPromoBanner) {
      if (/(share_count|forward_count)/i.test(id)) {
        const count = readCandidate(element)
        if (count !== null) out.shares = count
      } else {
        const count = extractLabeledCount(combined, /kali\s+dibagikan|bagikan|shares?/)
        if (count !== null) out.shares = count
      }
    }

    if (out.saves === undefined && !isPromoBanner) {
      if (/(favorite_count|collect_count|bookmark_count)/i.test(id)) {
        const count = readCandidate(element)
        if (count !== null) out.saves = count
      } else {
        const count = extractLabeledCount(combined, /favorit|simpan|saves?|bookmarks?/)
        if (count !== null) out.saves = count
      }
    }
  }

  return out
}

/**
 * Fallback view-count reader for TikTok/Instagram profile grids when a single-post
 * screen hides numeric play counts on the overlay but tiles expose caption + views.
 */
export function extractProfileGridViewsForCaption(
  elements: readonly ScreenElement[],
  captionSnippet?: string | null,
): number | undefined {
  const normalizedCaption = (captionSnippet ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
  const needle = normalizedCaption.slice(0, 24)

  if (needle.length >= 6) {
    for (const element of elements) {
      const combined = `${element.text} ${element.label}`.toLowerCase().replace(/\s+/g, ' ').trim()
      if (!combined.includes(needle)) continue
      const labeled = extractLabeledCount(
        combined,
        /penayangan|tayangan|views?|plays?|diputar|ditonton/,
      )
      if (labeled !== null) return labeled
    }
  }

  for (const element of elements) {
    const id = element.identifier.toLowerCase()
    if (!/(play_count|view_count|video_views|grid_item|aweme_play)/i.test(id)) continue
    const count = parseCompactMetricCount(element.text) ?? parseCompactMetricCount(element.label)
    if (count !== null) return count
  }

  return undefined
}

export interface MobileMetricsReadResult {
  ok: boolean
  metrics?: SyncedPostMetrics
  error?: string
}

export type MobilePlatformMetricsReader = (
  item: ClaimedMetricsSyncItem,
  signal?: AbortSignal,
) => Promise<MobileMetricsReadResult>

/**
 * Strictly read-only HP metrics reader: opens the published post URL natively,
 * extracts views/engagement from the accessibility tree (with TikTok profile grid
 * fallback when views are hidden on the player overlay), and resets to HOME.
 * Never taps publish, like, comment, edit, save, or delete controls.
 */
export function createDefaultMobileMetricsReader(
  invokeTool: MobileToolInvoker,
  options?: { stepDelayMs?: number; getCalibration?: () => MobileCalibrationConfig | undefined },
): MobilePlatformMetricsReader {
  const stepDelayMs = options?.stepDelayMs ?? 1200

  async function pause(signal?: AbortSignal): Promise<void> {
    if (stepDelayMs <= 0) return
    await delay(stepDelayMs, signal)
  }

  async function inspect(serial: string, signal?: AbortSignal): Promise<ScreenElement[]> {
    const result = await invokeTool(
      serial,
      'mobile_list_elements_on_screen',
      { format: 'json' },
      signal,
    )
    if (result.isError) {
      throw new Error(extractResultText(result) || 'Gagal membaca layar HP saat cek views')
    }
    return parseScreenElements(extractResultText(result))
  }

  return async (item, signal) => {
    const calibration = options?.getCalibration?.()
    try {
      signal?.throwIfAborted()
      const appsRes = await invokeTool(item.deviceSerial, 'mobile_list_apps', {}, signal)
      if (appsRes.isError) {
        return { ok: false, error: 'Gagal memeriksa aplikasi di HP saat sinkronisasi views' }
      }
      const installed = parseInstalledPackages(extractResultText(appsRes))
      const packageName = resolvePlatformPackages(item.platform, calibration).find((candidate) =>
        installed.has(candidate),
      )
      if (!packageName) {
        return { ok: false, error: `Aplikasi ${item.platform} belum terpasang di ${item.deviceName}` }
      }

      const openRes = await invokeTool(
        item.deviceSerial,
        'mobile_open_url',
        { url: item.linkUpload },
        signal,
      )
      if (openRes.isError) {
        return { ok: false, error: `Gagal membuka tautan ${item.platform} di HP` }
      }
      await pause(signal)

      let elements = await inspect(item.deviceSerial, signal)
      const popupDismissPatterns = resolveRolePatterns(
        item.platform,
        'popupDismiss',
        POPUP_DISMISS_PATTERNS,
        calibration,
      )
      const popupDismiss = elements.find((element) => {
        if (!isTappable(element)) return false
        const haystack = elementHaystack(element)
        if (PUBLISH_PATTERNS.some((p) => p.test(haystack))) return false
        if (CART_SAVE_PATTERNS.some((p) => p.test(haystack))) return false
        return popupDismissPatterns.some((p) => p.test(haystack))
      })
      if (popupDismiss && Object.keys(extractPostMetricsFromElements(elements, item.platform, calibration)).length === 0) {
        const tapArgs = popupDismiss.ref
          ? { ref: popupDismiss.ref }
          : { x: popupDismiss.x, y: popupDismiss.y }
        await invokeTool(item.deviceSerial, 'mobile_click_on_screen_at_coordinates', tapArgs, signal).catch(() => {})
        await pause(signal)
        elements = await inspect(item.deviceSerial, signal)
      }

      const metrics = extractPostMetricsFromElements(elements, item.platform, calibration)

      if (item.platform === 'tiktok' && metrics.views === undefined) {
        const cleanHandle = item.expectedUsername.trim().replace(/^@+/, '')
        if (cleanHandle) {
          const profileRes = await invokeTool(
            item.deviceSerial,
            'mobile_open_url',
            { url: `https://www.tiktok.com/@${cleanHandle}` },
            signal,
          )
          if (!profileRes.isError) {
            await pause(signal)
            const gridElements = await inspect(item.deviceSerial, signal)
            const gridViews = extractProfileGridViewsForCaption(gridElements, item.captionSnippet)
            if (gridViews !== undefined) {
              metrics.views = gridViews
            }
          }
        }
      }

      await invokeTool(item.deviceSerial, 'mobile_press_button', { button: 'HOME' }, signal).catch(() => {})

      if (Object.keys(metrics).length === 0) {
        return { ok: false, error: 'Angka views/metrik belum terbaca pada layar aplikasi HP' }
      }
      return { ok: true, metrics }
    } catch (error) {
      await invokeTool(item.deviceSerial, 'mobile_press_button', { button: 'HOME' }).catch(() => {})
      return {
        ok: false,
        error: sanitizeErrorMessage(error, 'Gagal membaca metrik postingan di HP'),
      }
    }
  }
}

export interface PlatformDryRunCalibrationEntry {
  platform: ClaimedMobileUploadJob['platform']
  installedPackage: string | null
  launched: boolean
  screenLockedDetected?: boolean
  loginWallDetected: boolean
  mismatchedHandle: string | null
  elementCount: number
  matchedRoles: PlatformScreenDiagnostic['matchedRoles'] | null
  detectedMetrics: SyncedPostMetrics
  error?: string
}

export interface PlatformDryRunCalibrationReport {
  serial: string
  checkedAt: string
  platforms: PlatformDryRunCalibrationEntry[]
}

/**
 * Non-destructive live screen calibration helper for real Android phones:
 * inspects installed packages, launches each platform, checks login walls,
 * verifies account identity, diagnoses upload/cart/comment selectors, and
 * reads sample metric nodes without ever tapping Publish, Save, or Send.
 */
export async function runPlatformDryRunCalibration(
  invokeTool: MobileToolInvoker,
  input: {
    serial: string
    platforms?: readonly ClaimedMobileUploadJob['platform'][]
    expectedUsername?: string
    sampleTikTokUrl?: string
    stepDelayMs?: number
    calibration?: MobileCalibrationConfig
    signal?: AbortSignal
  },
): Promise<PlatformDryRunCalibrationReport> {
  const stepDelayMs = input.stepDelayMs ?? 1200
  const platforms = input.platforms ?? (['tiktok', 'shopee', 'instagram', 'facebook'] as const)
  const appsRes = await invokeTool(input.serial, 'mobile_list_apps', {}, input.signal)
  const installed = appsRes.isError
    ? new Set<string>()
    : parseInstalledPackages(extractResultText(appsRes))

  const results: PlatformDryRunCalibrationEntry[] = []

  for (const platform of platforms) {
    input.signal?.throwIfAborted()
    const installedPackage =
      resolvePlatformPackages(platform, input.calibration).find((candidate) => installed.has(candidate)) ?? null
    if (!installedPackage) {
      results.push({
        platform,
        installedPackage: null,
        launched: false,
        loginWallDetected: false,
        mismatchedHandle: null,
        elementCount: 0,
        matchedRoles: null,
        detectedMetrics: {},
      })
      continue
    }

    try {
      const openRes =
        platform === 'tiktok' && input.sampleTikTokUrl
          ? await invokeTool(input.serial, 'mobile_open_url', { url: input.sampleTikTokUrl }, input.signal)
          : await invokeTool(input.serial, 'mobile_launch_app', { packageName: installedPackage }, input.signal)
      if (openRes.isError) {
        results.push({
          platform,
          installedPackage,
          launched: false,
          loginWallDetected: false,
          mismatchedHandle: null,
          elementCount: 0,
          matchedRoles: null,
          detectedMetrics: {},
          error: extractResultText(openRes) || 'Gagal membuka aplikasi di HP',
        })
        continue
      }
      if (stepDelayMs > 0) await delay(stepDelayMs, input.signal)

      const listRes = await invokeTool(
        input.serial,
        'mobile_list_elements_on_screen',
        { format: 'json' },
        input.signal,
      )
      if (listRes.isError) {
        results.push({
          platform,
          installedPackage,
          launched: true,
          loginWallDetected: false,
          mismatchedHandle: null,
          elementCount: 0,
          matchedRoles: null,
          detectedMetrics: {},
          error: extractResultText(listRes) || 'Gagal membaca elemen layar HP',
        })
        continue
      }

      const rawText = extractResultText(listRes)
      const elements = parseScreenElements(rawText)
      const diagnostic = diagnosePlatformScreenElements(rawText, platform, input.calibration)
      const screenLockedDetected = detectScreenLocked(elements)
      const loginWallDetected = detectLoginWall(
        elements,
        resolveRolePatterns(platform, 'create', CREATE_PATTERNS[platform], input.calibration),
      )
      const mismatchedHandle = input.expectedUsername
        ? detectAccountMismatch(elements, input.expectedUsername)
        : null
      const detectedMetrics =
        platform === 'tiktok' || platform === 'instagram'
          ? extractPostMetricsFromElements(elements, platform, input.calibration)
          : {}

      results.push({
        platform,
        installedPackage,
        launched: true,
        screenLockedDetected,
        loginWallDetected,
        mismatchedHandle,
        elementCount: diagnostic.elementCount,
        matchedRoles: diagnostic.matchedRoles,
        detectedMetrics,
      })
    } catch (error) {
      results.push({
        platform,
        installedPackage,
        launched: false,
        loginWallDetected: false,
        mismatchedHandle: null,
        elementCount: 0,
        matchedRoles: null,
        detectedMetrics: {},
        error: sanitizeErrorMessage(error, 'Dry-run kalibrasi layar gagal'),
      })
    }
  }

  await invokeTool(input.serial, 'mobile_press_button', { button: 'HOME' }, input.signal).catch(() => {})

  return {
    serial: input.serial,
    checkedAt: new Date().toISOString(),
    platforms: results,
  }
}

const GENERIC_PROFILE_LABEL_PATTERN =
  /^(?:beranda|home|teman|friends|menu|notifikasi|notifications?|video|reels?|marketplace|grup|groups?|buat cerita|tambahkan ke cerita|add to story|your story|cerita anda|ceritamu|instagram|explore|for you|direct|messages?|activity|edit profil|edit profile|lihat dasbor|see dashboard|buka pengalih profil|open profile switcher|pengalih profil|profile switcher|profil|profile|cari|search|pesan|messenger|postingan|posts?|foto|photos?|tentang|about|pengikut|followers?|mengikuti|following|lainnya|more|bagikan|share|suka|like|komentar|comment|kirim|send|apa yang anda pikirkan\??|what'?s on your mind\??|foto atau video|photo\/video|keluar|log\s*out|pengaturan|settings?|kembali|back|tutup|close|saya|me|you|akun|kotak masuk|inbox|toko|shop|keranjang|cart|chat|live|mall|feed|notifikasi baru|lihat profil anda|view your profile|tambahkan teman|add friend|bantu|help|promosikan|promote|tiktok studio|bagikan profil|share profile|edit)$/i

const FACEBOOK_PROFILE_CONTEXT_PATTERN =
  /\b(pengalih\s+profil|profile\s+switcher|edit\s+profil|edit\s+profile|tambahkan\s+ke\s+cerita|add\s+to\s+story|lihat\s+dasbor|see\s+dashboard|lihat\s+profil|view\s+your\s+profile|buat\s+postingan|apa\s+yang\s+anda\s+pikirkan)\b/i

function cleanProfileDisplayCandidate(raw: string): string | null {
  const cleaned = raw.replace(/\s+/g, ' ').trim()
  if (cleaned.length < 2 || cleaned.length > 60) return null
  if (/^\d+(?:[.,]\d+)?(?:\s*(?:rb|jt|k|m|b))?$/i.test(cleaned)) return null
  if (/^@\d{6,}$/.test(cleaned)) return null
  if (GENERIC_PROFILE_LABEL_PATTERN.test(cleaned)) return null
  if (/\b(?:pengikut|followers?|mengikuti|following|teman|friends?|suka|likes?|notifikasi|tab\s+\d)\b/i.test(cleaned)) {
    return null
  }
  return cleaned
}

/**
 * Extracts the currently active profile handle (`@username`) or Facebook profile
 * display name (e.g. `Pucitaw Taw`) from a phone accessibility element dump.
 */
export function extractActiveProfileHandle(
  elements: readonly ScreenElement[],
  platform: ClaimedMobileUploadJob['platform'],
  calibration?: MobileCalibrationConfig,
): string | null {
  // 0. Prefer explicit calibrated profileHandle overrides when configured.
  const handleOverrides = compileRoleOverrideMatchers(calibration, platform, 'profileHandle')
  for (const matcher of handleOverrides) {
    for (const element of elements) {
      if (!matchesCompiledMatcher(element, matcher)) continue
      const atMatches = `${element.text} ${element.label}`.match(/@([a-z0-9._-]{2,60})/gi) ?? []
      for (const raw of atMatches) {
        if (!ANDROID_RESOURCE_REF_PATTERN.test(raw)) return `@${raw.slice(1)}`
      }
      const candidate = cleanProfileDisplayCandidate(element.text || element.label)
      if (candidate) {
        if (platform === 'instagram' && !/^[a-z0-9._]{2,30}$/i.test(candidate)) {
          continue
        }
        if (platform !== 'facebook' && /^[a-z0-9._-]{2,60}$/i.test(candidate)) {
          return `@${candidate}`
        }
        return candidate
      }
    }
  }

  // 1. Prefer explicit @handle on profile/account/switcher/title/TikTok `:id/taw` nodes.
  const accountScoped = elements.filter(
    (element) =>
      !/row_feed|story_tray|reel_viewer|feed_post|comment/i.test(element.identifier) &&
      (/(?:account|profile|username|akun|switch_account|account_name|profile_handle|unique_id|nickname|user_id|handle|:id\/title\b|:id\/taw\b|:id\/teq\b)/i.test(
        `${element.identifier} ${element.type} ${element.label}`,
      ) ||
        (/(?:button|textview)/i.test(element.type) &&
          STANDALONE_HANDLE_PATTERN.test(element.text.trim()) &&
          !ANDROID_RESOURCE_REF_PATTERN.test(element.text.trim()))),
  )

  for (const element of accountScoped) {
    const matches = `${element.text} ${element.label}`.match(/@([a-z0-9._-]{2,60})/gi) ?? []
    for (const raw of matches) {
      if (ANDROID_RESOURCE_REF_PATTERN.test(raw)) continue
      return `@${raw.slice(1)}`
    }
  }

  // 2. Fallback for Instagram/Shopee profile header when @ prefix is omitted on title/handle node.
  // Instagram Home feed posts use `:id/row_feed_profile_header`, so only trust `:id/action_bar_title`
  // and strict single-token usernames (`[a-z0-9._]{2,30}`) on Instagram.
  if (platform === 'instagram' || platform === 'shopee') {
    if (platform === 'instagram') {
      for (const element of elements) {
        if (!/:id\/action_bar_title\b/i.test(element.identifier)) continue
        const candidate = cleanProfileDisplayCandidate(element.text || element.label)
        if (candidate && /^[a-z0-9._]{2,30}$/i.test(candidate)) {
          return `@${candidate}`
        }
      }
    } else {
      const shopeeIdPattern = /(?:action_bar_title|profile_header|username|account_name|shop_name|user_name)/i
      for (const element of elements) {
        if (!shopeeIdPattern.test(`${element.identifier} ${element.label}`)) {
          continue
        }
        const candidate = cleanProfileDisplayCandidate(element.text || element.label)
        if (candidate) {
          return /^[a-z0-9._-]{2,60}$/i.test(candidate) ? `@${candidate}` : candidate
        }
      }
    }
  }

  // 3. Facebook Indonesia / Global: profile display name (e.g. "Pucitaw Taw") near profile switcher/menu.
  if (platform === 'facebook') {
    const hasProfileContext = elements.some((element) =>
      FACEBOOK_PROFILE_CONTEXT_PATTERN.test(`${element.text} ${element.label}`),
    )
    if (hasProfileContext) {
      const switcherIndex = elements.findIndex((element) =>
        /\b(pengalih\s+profil|profile\s+switcher)\b/i.test(`${element.text} ${element.label}`),
      )
      if (switcherIndex > 0) {
        // On Samsung S22 Facebook Menu/Profile, the active profile name button sits right before "Buka pengalih profil".
        for (let i = switcherIndex - 1; i >= Math.max(0, switcherIndex - 4); i -= 1) {
          const el = elements[i]
          if (!el) continue
          const candidate = cleanProfileDisplayCandidate(el.text || el.label)
          if (candidate && /^[a-z0-9\p{L}][\p{L}\p{N}\s._-]{1,58}$/iu.test(candidate)) {
            return candidate
          }
        }
      }

      // Secondary check: Facebook profile header button/text near top of screen (before "Tambahkan ke cerita" / "Edit profil").
      const editIndex = elements.findIndex((element) =>
        /\b(tambahkan\s+ke\s+cerita|add\s+to\s+story|edit\s+profil|edit\s+profile)\b/i.test(
          `${element.text} ${element.label}`,
        ),
      )
      if (editIndex > 0) {
        for (let i = editIndex - 1; i >= Math.max(0, editIndex - 6); i -= 1) {
          const el = elements[i]
          if (!el) continue
          const candidate = cleanProfileDisplayCandidate(el.text || el.label)
          if (candidate && /^[a-z0-9\p{L}][\p{L}\p{N}\s._-]{1,58}$/iu.test(candidate)) {
            return candidate
          }
        }
      }
    }
  }

  return null
}

export type DeviceAccountChecker = (
  check: ClaimedDeviceAccountCheck,
  signal?: AbortSignal,
) => Promise<DevicePlatformCheckResult[]>

/**
 * Strictly read-only per-phone account health inspector:
 * 1. Calls `mobile_list_apps` once to detect installed vs missing platform apps.
 * 2. Launches each installed platform app, checks lockscreen/login walls, navigates
 *    to the Profile tab if needed, and reads the active handle/display name.
 * 3. Always returns the phone to HOME and never taps publish/post/logout controls.
 */
export function createDefaultDeviceAccountChecker(
  invokeTool: MobileToolInvoker,
  options?: { stepDelayMs?: number; getCalibration?: () => MobileCalibrationConfig | undefined },
): DeviceAccountChecker {
  const stepDelayMs = options?.stepDelayMs ?? 1200

  async function pause(signal?: AbortSignal): Promise<void> {
    if (stepDelayMs <= 0) return
    await delay(stepDelayMs, signal)
  }

  async function inspect(serial: string, signal?: AbortSignal): Promise<ScreenElement[]> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await invokeTool(
        serial,
        'mobile_list_elements_on_screen',
        { format: 'json' },
        signal,
      )
      if (!result.isError) {
        const elements = parseScreenElements(extractResultText(result))
        if (attempt > 0 || !isAppScreenUnread(elements)) return elements
        await pause(signal)
        continue
      }
      const message = extractResultText(result) || 'Gagal membaca elemen layar HP'
      if (attempt === 0 && TRANSIENT_UI_DUMP_ERROR_PATTERN.test(message)) {
        if (stepDelayMs > 0) await delay(Math.max(stepDelayMs, 1500), signal)
        continue
      }
      throw new Error(message)
    }
    throw new Error('Gagal membaca elemen layar HP')
  }

  return async (check, signal) => {
    signal?.throwIfAborted()
    const calibration = options?.getCalibration?.()
    const listApps = () => invokeTool(check.deviceSerial, 'mobile_list_apps', {}, signal)
    let appsRes = await listApps()
    for (let retry = 0; retry < 2 && appsRes.isError; retry += 1) {
      // Right after the app on the PC restarts, or behind a playing video, the first answers can
      // fail. From the home screen a moment later the same question works.
      await invokeTool(check.deviceSerial, 'mobile_press_button', { button: 'HOME' }, signal).catch(() => {})
      if (stepDelayMs > 0) await delay(Math.max(stepDelayMs, 5000), signal)
      appsRes = await listApps()
    }
    if (appsRes.isError) {
      const reason = sanitizeErrorMessage(new Error(extractResultText(appsRes)), 'HP tidak menjawab')
      return check.platforms.map((platform) => ({
        platform,
        // Unknown, which is not the same as missing.
        appInstalled: true,
        loginState: 'check_failed',
        activeHandle: null,
        statusMessage: `Gagal memeriksa daftar aplikasi di HP: ${reason}`.slice(0, 300),
      }))
    }

    const installed = parseInstalledPackages(extractResultText(appsRes))
    const results: DevicePlatformCheckResult[] = []

    try {
      for (const platform of check.platforms) {
        signal?.throwIfAborted()
        const packageName = resolvePlatformPackages(platform, calibration).find((candidate) =>
          installed.has(candidate),
        )
        if (!packageName) {
          results.push({
            platform,
            appInstalled: false,
            loginState: 'app_missing',
            activeHandle: null,
            statusMessage: 'Aplikasi belum terpasang di HP',
          })
          continue
        }

        try {
          const launchRes = await invokeTool(
            check.deviceSerial,
            'mobile_launch_app',
            { packageName },
            signal,
          )
          if (launchRes.isError) {
            results.push({
              platform,
              appInstalled: true,
              loginState: 'check_failed',
              activeHandle: null,
              statusMessage: extractResultText(launchRes) || 'Gagal membuka aplikasi di HP',
            })
            continue
          }
          if (stepDelayMs > 0) await delay(Math.max(stepDelayMs, 2200), signal)

          const createPatterns = resolveRolePatterns(
            platform,
            'create',
            CREATE_PATTERNS[platform],
            calibration,
          )
          let unreadable: unknown
          const { opened, elements } = await openProfileTab({
            platform,
            calibration,
            // Facebook has no tab of that exact name everywhere; the others do.
            exactOnly: platform !== 'facebook',
            attempts: platform === 'shopee' ? 2 : 1,
            // Away from its profile page Shopee shows other people's names, such as a live host's.
            canStartOnProfile: true,
            showsAccount: (list) =>
              platform === 'shopee'
                ? extractShopeeProfileHandle(list, calibration) !== null
                : extractActiveProfileHandle(list, platform, calibration) !== null,
            read: async () => {
              try {
                const screen = await inspect(check.deviceSerial, signal)
                unreadable = undefined
                return screen
              } catch (error) {
                signal?.throwIfAborted()
                unreadable = error
                return []
              }
            },
            tap: async (element) => {
              const point = element.ref ? { ref: element.ref } : { x: element.x, y: element.y }
              const tapped = await invokeTool(
                check.deviceSerial,
                'mobile_click_on_screen_at_coordinates',
                point,
                signal,
              )
              return !tapped.isError
            },
            back: async () => {
              await invokeTool(check.deviceSerial, 'mobile_press_button', { button: 'BACK' }, signal).catch(
                () => {},
              )
            },
            relaunch: async () => {
              await invokeTool(check.deviceSerial, 'mobile_launch_app', { packageName }, signal).catch(() => {})
              if (stepDelayMs > 0) await delay(Math.max(stepDelayMs, 2200), signal)
            },
            settle: async () => {
              if (stepDelayMs > 0) await delay(Math.max(stepDelayMs, 2000), signal)
            },
          })
          if (unreadable) throw unreadable
          if (detectScreenLocked(elements)) {
            results.push({
              platform,
              appInstalled: true,
              loginState: 'check_failed',
              activeHandle: null,
              statusMessage: 'Layar HP terkunci saat pengecekan akun',
            })
            continue
          }
          const handle = opened ? extractActiveProfileHandle(elements, platform, calibration) : null
          if (!handle && detectLoginWall(elements, createPatterns)) {
            results.push({
              platform,
              appInstalled: true,
              loginState: 'logged_out',
              activeHandle: null,
              statusMessage: 'Aplikasi meminta login ulang di HP',
            })
            continue
          }
          if (!handle && isAppScreenUnread(elements)) throw new Error('Layar aplikasi tidak terbaca')
          if (platform === 'shopee' && !handle) {
            throw new Error(opened ? 'Nama akun di tab Saya Shopee tidak terbaca' : 'Tab Saya di Shopee tidak ditemukan')
          }

          results.push({
            platform,
            appInstalled: true,
            loginState: 'logged_in',
            activeHandle: handle,
            statusMessage: handle ? `Aktif sebagai ${handle}` : 'Aplikasi terhubung dan sudah login',
          })
        } catch (error) {
          results.push({
            platform,
            appInstalled: true,
            loginState: 'check_failed',
            activeHandle: null,
            statusMessage: sanitizeErrorMessage(error, 'Gagal mengecek akun aplikasi di HP'),
          })
        }
      }
    } finally {
      await invokeTool(check.deviceSerial, 'mobile_press_button', { button: 'HOME' }, signal).catch(
        () => {},
      )
    }

    return results
  }
}
