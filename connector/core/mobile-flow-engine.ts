import {
  compileCalibrationMatcher,
  type MobileCalibrationConfig,
} from '../protocol/mobile-calibration'
import {
  findBlockedTapWord,
  MIN_CAPTION_MATCH_LENGTH,
  resourceIdName,
  type ClaimedFlowRun,
  type FlowMetrics,
  type FlowStepResult,
  type MobileFlowAction,
} from '../protocol/mobile-flow'
import {
  canonicalProfileUrl,
  delay,
  detectScreenLocked,
  elementHaystack,
  extractLabeledCount,
  extractResultText,
  isPlatformLoginWall,
  isTappable,
  matchesCompiledMatcher,
  parseCompactMetricCount,
  parseInstalledPackages,
  parseScreenElements,
  POPUP_DISMISS_PATTERNS,
  resolvePlatformPackages,
  resolveRolePatterns,
  sanitizeErrorMessage,
  TRANSIENT_UI_DUMP_ERROR_PATTERN,
  type CapturedFailureScreenshot,
  type MobileToolInvoker,
  type ScreenElement,
} from './mobile-platform-uploader'

export interface MobileFlowOutcome {
  ok: boolean
  steps: FlowStepResult[]
  metrics: FlowMetrics
  failedStepId?: string
  /** True when the screen no longer matches the step; false for phone, login or network trouble. */
  stepFault: boolean
  message?: string
  /** What the phone showed when a step no longer matched. */
  screenshot?: CapturedFailureScreenshot
}

export type MobileFlowRunner = (
  run: Pick<ClaimedFlowRun, 'platform' | 'deviceName' | 'deviceSerial' | 'steps' | 'post'>,
  hooks?: {
    signal?: AbortSignal
    onStep?: (stepId: string, status: 'running' | FlowStepResult['status'], message?: string) => Promise<void>
  },
) => Promise<MobileFlowOutcome>

/** The screen did not offer what the step describes: this is what recalibration fixes. */
class FlowStepError extends Error {}

/** The phone itself is not usable right now; the flow is not to blame. */
class FlowDeviceError extends Error {}

type NumberPosition = NonNullable<Extract<MobileFlowAction, { do: 'read' }>['number']>

function matchTarget(
  elements: readonly ScreenElement[],
  target: readonly string[],
  accept: (element: ScreenElement) => boolean = () => true,
): ScreenElement | null {
  for (const pattern of target) {
    const matcher = compileCalibrationMatcher(pattern)
    const hit = elements.find((element) => accept(element) && matchesCompiledMatcher(element, matcher))
    if (hit) return hit
  }
  return null
}

function readOwnNumber(element: ScreenElement): number | null {
  return parseCompactMetricCount(element.text) ?? parseCompactMetricCount(element.label)
}

/** `2 hari lalu · 1.234 tayangan` holds two numbers; only then does the label decide which one. */
function readLabelledNumber(element: ScreenElement, label: RegExp): number | null {
  const combined = `${element.text} ${element.label}`
  const numbers = element.text.match(/\d[\d.,]*/g) ?? element.label.match(/\d[\d.,]*/g) ?? []
  if (numbers.length > 1) {
    const labelled = extractLabeledCount(combined, label)
    if (labelled !== null) return labelled
  }
  return readOwnNumber(element)
}

/** Reads the closest number on one side of a label, e.g. `1.234` drawn above `Tayangan`. */
export function readNumberBeside(
  elements: readonly ScreenElement[],
  anchor: ScreenElement,
  position: Exclude<NumberPosition, 'self'>,
): number | null {
  if (anchor.x === undefined || anchor.y === undefined) return null
  const vertical = position === 'above' || position === 'below'
  const sign = position === 'above' || position === 'left' ? -1 : 1
  let best: { value: number; distance: number } | null = null
  for (const element of elements) {
    if (element === anchor || element.x === undefined || element.y === undefined) continue
    const along = sign * (vertical ? element.y - anchor.y : element.x - anchor.x)
    const across = Math.abs(vertical ? element.x - anchor.x : element.y - anchor.y)
    if (along <= 0) continue
    // Stay in the same column (or row) as the label, so a neighbour's number is never picked up.
    const size = vertical
      ? Math.max(anchor.width ?? 0, element.width ?? 0)
      : Math.max(anchor.height ?? 0, element.height ?? 0)
    if (across > Math.max(40, size / 2)) continue
    const value = readOwnNumber(element)
    if (value === null) continue
    if (!best || along < best.distance) best = { value, distance: along }
  }
  return best?.value ?? null
}

function normalizeCaption(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Replays a stored read-only flow on one phone. Never taps a control on the blocked list. */
export function createMobileFlowRunner(
  invokeTool: MobileToolInvoker,
  options?: {
    /** Pause after every action so the screen can settle. */
    stepDelayMs?: number
    /** How long a tap or read keeps looking for its element. */
    findTimeoutMs?: number
    getCalibration?: () => MobileCalibrationConfig | undefined
    captureFailureScreenshot?: (serial: string) => Promise<CapturedFailureScreenshot | undefined>
  },
): MobileFlowRunner {
  const stepDelayMs = options?.stepDelayMs ?? 1200
  const findTimeoutMs = options?.findTimeoutMs ?? 6000

  return async (run, hooks) => {
    const signal = hooks?.signal
    const calibration = options?.getCalibration?.()
    const serial = run.deviceSerial
    const metrics: FlowMetrics = {}
    const results: FlowStepResult[] = []

    async function call(tool: string, args: Record<string, unknown>, failure: string): Promise<string> {
      const result = await invokeTool(serial, tool, args, signal)
      const text = extractResultText(result)
      if (result.isError) throw new FlowDeviceError(text ? `${failure}: ${text}` : failure)
      return text
    }

    async function look(): Promise<ScreenElement[]> {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const text = await call(
            'mobile_list_elements_on_screen',
            { format: 'json' },
            'Layar HP tidak terbaca',
          )
          const elements = parseScreenElements(text)
          if (detectScreenLocked(elements)) throw new FlowDeviceError('Layar HP terkunci')
          return elements
        } catch (error) {
          const transient =
            error instanceof FlowDeviceError && TRANSIENT_UI_DUMP_ERROR_PATTERN.test(error.message)
          if (!transient || attempt >= 2) throw error
          await delay(stepDelayMs, signal)
        }
      }
    }

    /** Keeps looking until `pick` finds something or time runs out. */
    async function find<T>(
      pick: (elements: ScreenElement[]) => T | null,
      timeoutMs: number,
      missing: string,
    ): Promise<T> {
      const deadline = Date.now() + timeoutMs
      for (;;) {
        const elements = await look()
        const hit = pick(elements)
        if (hit !== null) return hit
        if (Date.now() >= deadline) {
          if (isPlatformLoginWall(elements, run.platform, calibration)) {
            throw new FlowDeviceError('Aplikasi meminta login. Masuk dulu di HP ini')
          }
          throw new FlowStepError(missing)
        }
        await delay(Math.min(1000, Math.max(stepDelayMs, 1)), signal)
      }
    }

    async function tap(element: ScreenElement): Promise<void> {
      const point =
        element.x !== undefined && element.y !== undefined
          ? { x: element.x, y: element.y }
          : { ref: element.ref }
      await call('mobile_click_on_screen_at_coordinates', point, 'Layar tidak bisa ditekan')
    }

    function assertTapAllowed(element: ScreenElement): void {
      const blocked = findBlockedTapWord(
        element.text,
        element.label,
        resourceIdName(element.identifier),
      )
      if (blocked) throw new FlowStepError(`Tombol "${blocked}" tidak boleh ditekan saat baca performa`)
    }

    /** Returns a short human-readable note for the step list, if there is one. */
    async function perform(action: MobileFlowAction): Promise<string | undefined> {
      switch (action.do) {
        case 'open_app': {
          const installed = parseInstalledPackages(
            await call('mobile_list_apps', {}, 'Daftar aplikasi tidak terbaca'),
          )
          const packageName = resolvePlatformPackages(run.platform, calibration).find((name) =>
            installed.has(name),
          )
          if (!packageName) throw new FlowDeviceError(`Aplikasi belum terpasang di ${run.deviceName}`)
          await call('mobile_launch_app', { packageName }, 'Aplikasi tidak bisa dibuka')
          return undefined
        }
        case 'open_post':
          await call('mobile_open_url', { url: run.post.linkUpload }, 'Postingan tidak bisa dibuka')
          return undefined
        case 'open_profile':
          await call(
            'mobile_open_url',
            { url: canonicalProfileUrl(run.platform, run.post.expectedUsername) },
            'Profil tidak bisa dibuka',
          )
          return undefined
        case 'tap': {
          const element = await find(
            (elements) => matchTarget(elements, action.target, isTappable),
            findTimeoutMs,
            `Tidak menemukan "${action.target[0]}" di layar`,
          )
          assertTapAllowed(element)
          await tap(element)
          return undefined
        }
        case 'tap_post': {
          const needle = normalizeCaption(run.post.captionSnippet ?? '').slice(0, 24)
          if (needle.length < MIN_CAPTION_MATCH_LENGTH) {
            throw new FlowDeviceError('Caption postingan terlalu pendek untuk dicari')
          }
          const element = await find(
            (elements) =>
              elements.find(
                (item) =>
                  isTappable(item) && normalizeCaption(`${item.text} ${item.label}`).includes(needle),
              ) ?? null,
            findTimeoutMs,
            'Postingan dengan caption ini tidak terlihat di layar',
          )
          await tap(element)
          return undefined
        }
        case 'wait_for':
          await find(
            (elements) => matchTarget(elements, action.target),
            action.timeoutMs ?? 8000,
            `"${action.target[0]}" tidak muncul`,
          )
          return undefined
        case 'wait':
          await delay(stepDelayMs > 0 ? action.ms : 0, signal)
          return undefined
        case 'scroll':
          for (let count = 0; count < (action.times ?? 1); count += 1) {
            await call(
              'mobile_swipe_on_screen',
              // The gesture direction is the opposite of where the page moves.
              { direction: action.direction === 'down' ? 'up' : 'down' },
              'Layar tidak bisa digeser',
            )
            await delay(stepDelayMs, signal)
          }
          return undefined
        case 'back':
          await call('mobile_press_button', { button: 'BACK' }, 'Tombol kembali gagal')
          return undefined
        case 'close_popup': {
          const elements = await look()
          const popup = action.target
            ? matchTarget(elements, action.target, isTappable)
            : (elements.find(
                (element) =>
                  isTappable(element) &&
                  resolveRolePatterns(run.platform, 'popupDismiss', POPUP_DISMISS_PATTERNS, calibration)
                    .some((pattern) => pattern.test(elementHaystack(element))),
              ) ?? null)
          if (!popup) return 'Tidak ada popup'
          assertTapAllowed(popup)
          await tap(popup)
          return 'Popup ditutup'
        }
        case 'read': {
          const position = action.number ?? 'self'
          const value = await find(
            (elements) => {
              for (const pattern of action.target) {
                const matcher = compileCalibrationMatcher(pattern)
                for (const element of elements) {
                  if (!matchesCompiledMatcher(element, matcher)) continue
                  const count =
                    position === 'self'
                      ? readLabelledNumber(element, matcher.regex)
                      : readNumberBeside(elements, element, position)
                  if (count !== null) return count
                }
              }
              return null
            },
            findTimeoutMs,
            `Angka di "${action.target[0]}" tidak terbaca`,
          )
          metrics[action.metric] = value
          return value.toLocaleString('id-ID')
        }
      }
    }

    /** Progress is for people watching; losing one update must not fail the run. */
    const notify: NonNullable<typeof hooks>['onStep'] = async (...update) => {
      await hooks?.onStep?.(...update).catch(() => {})
    }

    let failure: Pick<MobileFlowOutcome, 'failedStepId' | 'stepFault' | 'message' | 'screenshot'> | null =
      null
    for (const step of run.steps) {
      try {
        signal?.throwIfAborted()
        await notify(step.id, 'running')
        const message = await perform(step.action)
        if (stepDelayMs > 0) await delay(stepDelayMs, signal)
        results.push({ id: step.id, status: 'ok', ...(message ? { message } : {}) })
        await notify(step.id, 'ok', message)
      } catch (error) {
        const stepFault = error instanceof FlowStepError
        const message = sanitizeErrorMessage(error, 'Langkah ini gagal dijalankan').slice(0, 280)
        if (stepFault && step.optional) {
          results.push({ id: step.id, status: 'skipped', message })
          await notify(step.id, 'skipped', message)
          continue
        }
        results.push({ id: step.id, status: 'failed', message })
        await notify(step.id, 'failed', message)
        const screenshot = stepFault
          ? await options?.captureFailureScreenshot?.(serial).catch(() => undefined)
          : undefined
        failure = { failedStepId: step.id, stepFault, message, ...(screenshot ? { screenshot } : {}) }
        break
      }
    }
    await invokeTool(serial, 'mobile_press_button', { button: 'HOME' }).catch(() => {})

    return { ok: failure === null, steps: results, metrics, stepFault: false, ...(failure ?? {}) }
  }
}
