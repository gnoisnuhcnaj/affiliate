import {
  compileCalibrationMatcher,
  type MobileCalibrationConfig,
} from '../protocol/mobile-calibration'
import {
  findBlockedTapWord,
  flowNeedsProducts,
  isUploadKind,
  FLOW_KIND_LABELS,
  MAX_FAILURE_SCREEN,
  MIN_CAPTION_MATCH_LENGTH,
  WAITING_FOR_PERSON,
  resourceIdName,
  type ClaimedReadRun,
  type FlowMetrics,
  type FlowStepResult,
  type MobileFlowAction,
  type MobileFlowKind,
  type MobileFlowPost,
  type MobileFlowStep,
  type MobileFlowUpload,
} from '../protocol/mobile-flow'
import { deviceAlbumName, resolveAlbumTarget } from '../protocol/mobile-upload-media'
import {
  canonicalProfileUrl,
  delay,
  detectScreenLocked,
  elementHaystack,
  extractLabeledCount,
  extractResultText,
  findFirstGalleryVideo,
  findPublishButton,
  isAppScreenUnread,
  isCameraGalleryTile,
  isPlatformLoginWall,
  isTappable,
  matchesCompiledMatcher,
  parseCompactMetricCount,
  parseInstalledPackages,
  parseScreenElements,
  pickProductTitle,
  POPUP_DISMISS_PATTERNS,
  resolvePlatformPackages,
  resolveRolePatterns,
  sanitizeErrorMessage,
  TRANSIENT_UI_DUMP_ERROR_PATTERN,
  type CapturedFailureScreenshot,
  type MobileToolInvoker,
  type ScreenElement,
  type UploadFlowPreparer,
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
  /** The same moment as a list of controls, so the step can be repaired without touching the phone. */
  screen?: string
}

export type FlowStepListener = (
  stepId: string,
  status: 'running' | FlowStepResult['status'],
  message?: string,
) => Promise<void>

export interface FlowHooks {
  signal?: AbortSignal
  onStep?: FlowStepListener
}

export type MobileFlowRunner = (
  run: Pick<ClaimedReadRun, 'platform' | 'deviceName' | 'deviceSerial' | 'steps' | 'post'>,
  hooks?: FlowHooks,
) => Promise<MobileFlowOutcome>

interface FlowEngineOptions {
  /** Pause after every action so the screen can settle. */
  stepDelayMs?: number
  /** How long a tap or read keeps looking for its element. */
  findTimeoutMs?: number
  /** How long a person gets to answer a permission question on the phone. */
  permissionWaitMs?: number
  getCalibration?: () => MobileCalibrationConfig | undefined
  captureFailureScreenshot?: (serial: string) => Promise<CapturedFailureScreenshot | undefined>
}

/** Everything one replay needs. Texts and links come from here, never from the steps. */
interface FlowPlay {
  kind: MobileFlowKind
  platform: ClaimedReadRun['platform']
  deviceName: string
  deviceSerial: string
  steps: readonly MobileFlowStep[]
  post?: MobileFlowPost
  /** File names in the order they have to appear in the post. */
  upload?: Pick<MobileFlowUpload, 'caption' | 'productNames'> & {
    mediaFileNames: readonly string[]
    album: string
  }
}

/**
 * How apps let you wave away their own promotions, which show up on any screen and any day. Only the
 * whole label counts, so words inside a caption or a comment are never pressed.
 */
const PROMO_DISMISS_LABEL = /^(?:lain kali|nanti saja|jangan sekarang|mungkin nanti|not now|maybe later)$/i

/** The screen did not offer what the step describes: this is what recalibration fixes. */
class FlowStepError extends Error {}

/** The phone itself is not usable right now; the flow is not to blame. */
class FlowDeviceError extends Error {}

type NumberPosition = NonNullable<Extract<MobileFlowAction, { do: 'read' }>['number']>

/** What Android asks on top of the app, e.g. "Izinkan TikTok merekam audio?". Only the owner may answer. */
function readPermissionQuestion(elements: readonly ScreenElement[]): string | null {
  const asked = elements.filter(({ identifier }) => /:id\/permission_(?:message|allow|deny)/.test(identifier))
  if (asked.length === 0) return null
  const message = asked.find(({ identifier }) => identifier.includes(':id/permission_message'))
  return (message?.text || message?.label || 'Izin aplikasi').trim().slice(0, 150)
}

function withAlbum(step: MobileFlowStep, album: string): MobileFlowStep {
  if (!('target' in step.action) || !step.action.target) return step
  const target = step.action.target.map((pattern) => resolveAlbumTarget(pattern, album))
  return { ...step, action: { ...step.action, target } as MobileFlowAction }
}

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

/**
 * The tiles of our own album, row by row; null unless there are exactly `count`. More of them means
 * this is another album, and pressing on would publish somebody's private photos.
 */
export function findPhotoTiles(
  elements: readonly ScreenElement[],
  target: readonly string[],
  count: number,
): ScreenElement[] | null {
  for (const pattern of target) {
    const matcher = compileCalibrationMatcher(pattern)
    const tiles = elements.filter(
      (element) =>
        element.x !== undefined &&
        element.y !== undefined &&
        isTappable(element) &&
        !isCameraGalleryTile(element) &&
        matchesCompiledMatcher(element, matcher),
    )
    if (tiles.length === 0) continue
    if (tiles.length !== count) return null
    const top = (element: ScreenElement) => element.y ?? 0
    const sameRow = (a: ScreenElement, b: ScreenElement) =>
      Math.abs(top(a) - top(b)) <= Math.max(20, (a.height ?? 0) / 2)
    return tiles.sort((a, b) => (sameRow(a, b) ? (a.x ?? 0) - (b.x ?? 0) : top(a) - top(b)))
  }
  return null
}

/** The number on a button such as "Berikutnya (5)", which says how many photos the app took. */
function readPickedCount(elements: readonly ScreenElement[]): number | null {
  for (const element of elements) {
    const count = /^\D{2,20}\((\d{1,2})\)$/.exec(element.text.trim() || element.label.trim())?.[1]
    if (count) return Number(count)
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

/** Letters and digits only: apps re-render emoji, hashtags and line breaks in their own way. */
/** Pure layout boxes say nothing about what can be pressed. */
const LAYOUT_TYPE = /Layout|ViewGroup|RecyclerView|ScrollView|ViewPager|GridView|^View$/

export function describeScreen(elements: readonly ScreenElement[]): string {
  const lines = elements
    .filter(({ text, label, identifier, type }) => text || label || (identifier && !LAYOUT_TYPE.test(type)))
    .map(({ type, text, label, identifier, x, y, disabled, selected }) =>
      [
        type.split('.').at(-1),
        text && `text=${JSON.stringify(text.slice(0, 80))}`,
        label && label !== text && `label=${JSON.stringify(label.slice(0, 80))}`,
        identifier && `id=${identifier}`,
        x !== undefined && y !== undefined && `at=${Math.round(x)},${Math.round(y)}`,
        selected && 'selected',
        disabled && 'disabled',
      ]
        .filter(Boolean)
        .join(' '),
    )
  let size = 0
  return [...new Set(lines)].filter((line) => (size += line.length + 1) <= MAX_FAILURE_SCREEN).join('\n')
}

function captionFingerprint(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Replays stored steps on one phone. Never taps a control on the kind's blocked list. */
function createFlowPlayer(invokeTool: MobileToolInvoker, options?: FlowEngineOptions) {
  const stepDelayMs = options?.stepDelayMs ?? 1200
  const findTimeoutMs = options?.findTimeoutMs ?? 6000
  const permissionWaitMs = options?.permissionWaitMs ?? 120_000

  return async (
    run: FlowPlay,
    hooks?: FlowHooks,
  ): Promise<{ outcome: MobileFlowOutcome; publishButton: ScreenElement | null }> => {
    const signal = hooks?.signal
    const calibration = options?.getCalibration?.()
    const serial = run.deviceSerial
    const metrics: FlowMetrics = {}
    /** One entry per step, also when it ran once per product. */
    const results = new Map<string, FlowStepResult>()
    const publishTarget = run.steps.flatMap((step) => (step.action.do === 'publish' ? step.action.target : []))
    let publishButton: ScreenElement | null = null
    let lastSeen: readonly ScreenElement[] = []
    let currentStepId = ''
    /** Time spent waiting for a person, which no step may lose from its own patience. */
    let waitedMs = 0

    async function call(tool: string, args: Record<string, unknown>, failure: string): Promise<string> {
      const result = await invokeTool(serial, tool, args, signal)
      const text = extractResultText(result)
      if (result.isError) throw new FlowDeviceError(text ? `${failure}: ${text}` : failure)
      return text
    }

    /** Every new phone asks these once. The run goes on by itself as soon as somebody answers. */
    async function look(): Promise<ScreenElement[]> {
      const askedAt = Date.now()
      for (let asked = false; ; asked = true) {
        const elements = await readScreen()
        const question = readPermissionQuestion(elements)
        if (!question) {
          if (asked) waitedMs += Date.now() - askedAt
          return elements
        }
        if (Date.now() - askedAt >= permissionWaitMs) {
          throw new FlowDeviceError(`HP menunggu jawaban Anda: "${question}" Jawab di layar HP, lalu coba lagi`)
        }
        if (!asked) await notify(currentStepId, 'running', `${WAITING_FOR_PERSON} "${question}"`)
        await delay(Math.max(stepDelayMs, 1), signal)
      }
    }

    async function readScreen(): Promise<ScreenElement[]> {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const text = await call(
            'mobile_list_elements_on_screen',
            { format: 'json' },
            'Layar HP tidak terbaca',
          )
          const elements = parseScreenElements(text)
          lastSeen = elements
          if (detectScreenLocked(elements)) throw new FlowDeviceError('Layar HP terkunci')
          if (attempt >= 2 || !isAppScreenUnread(elements)) return elements
          await delay(stepDelayMs, signal)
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
      const startedAt = Date.now() - waitedMs
      let promoClosed = false
      for (;;) {
        const elements = await look()
        const hit = pick(elements)
        if (hit !== null) return hit
        const promo = promoClosed
          ? undefined
          : elements.find(
              (element) =>
                isTappable(element) &&
                [element.text, element.label].some((label) => PROMO_DISMISS_LABEL.test(label.trim())),
            )
        if (promo) {
          promoClosed = true
          await tap(promo)
          await delay(stepDelayMs, signal)
          continue
        }
        if (Date.now() - waitedMs - startedAt >= timeoutMs) {
          if (isPlatformLoginWall(elements, run.platform, calibration)) {
            throw new FlowDeviceError('Aplikasi meminta login. Masuk dulu di HP ini')
          }
          throw new FlowStepError(missing)
        }
        await delay(Math.min(1000, Math.max(stepDelayMs, 1)), signal)
      }
    }

    /** The first tappable match, together with the screen it was found on. */
    function findOnScreen(target: readonly string[]) {
      return find(
        (elements) => {
          const element = matchTarget(elements, target, isTappable)
          return element && { element, elements }
        },
        findTimeoutMs,
        `Tidak menemukan "${target[0]}" di layar`,
      )
    }

    async function tap(element: ScreenElement): Promise<void> {
      const point =
        element.x !== undefined && element.y !== undefined
          ? { x: element.x, y: element.y }
          : { ref: element.ref }
      await call('mobile_click_on_screen_at_coordinates', point, 'Layar tidak bisa ditekan')
    }

    async function type(text: string, submit: boolean, failure: string): Promise<void> {
      await call('mobile_type_keys', { text, submit }, failure)
    }

    /** Checks the control that is really on screen; its locator may have looked harmless. */
    function assertTapAllowed(element: ScreenElement, elements: readonly ScreenElement[]): void {
      const blocked = findBlockedTapWord(
        run.kind,
        element.text,
        element.label,
        resourceIdName(element.identifier),
      )
      if (blocked) {
        throw new FlowStepError(`Tombol "${blocked}" tidak boleh ditekan di alur ${FLOW_KIND_LABELS[run.kind]}`)
      }
      if (
        isUploadKind(run.kind) &&
        (element === matchTarget(elements, publishTarget, isTappable) ||
          element === findPublishButton(elements, run.platform, calibration))
      ) {
        throw new FlowStepError('Langkah ini menekan tombol Posting, padahal belum waktunya')
      }
    }

    function showsCaption(elements: readonly ScreenElement[], caption: string, letters = 24): boolean {
      const expected = captionFingerprint(caption).slice(0, letters)
      return (
        expected.length < 3 ||
        elements.some((element) => captionFingerprint(`${element.text} ${element.label}`).includes(expected))
      )
    }

    /** Publishing with an empty or foreign caption cannot be undone, so look before the button. */
    function assertCaptionVisible(elements: readonly ScreenElement[], caption: string): void {
      if (!showsCaption(elements, caption)) throw new FlowStepError('Caption tidak terlihat di layar terakhir')
    }

    function requireUpload(): NonNullable<FlowPlay['upload']> {
      if (!run.upload) throw new FlowDeviceError('Langkah ini hanya untuk alur upload')
      return run.upload
    }

    function requirePost(): MobileFlowPost {
      if (!run.post) throw new FlowDeviceError('Langkah ini hanya untuk alur baca performa')
      return run.post
    }

    /** Returns a short human-readable note for the step list, if there is one. */
    async function perform(action: MobileFlowAction, productName: string): Promise<string | undefined> {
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
          await call('mobile_open_url', { url: requirePost().linkUpload }, 'Postingan tidak bisa dibuka')
          return undefined
        case 'open_profile':
          await call(
            'mobile_open_url',
            { url: canonicalProfileUrl(run.platform, requirePost().expectedUsername) },
            'Profil tidak bisa dibuka',
          )
          return undefined
        case 'tap': {
          const { element, elements } = await findOnScreen(action.target)
          if (action.unlessSelected && (element.selected || element.checked)) return 'Sudah menyala'
          assertTapAllowed(element, elements)
          await tap(element)
          return undefined
        }
        case 'tap_post': {
          const needle = normalizeCaption(requirePost().captionSnippet ?? '').slice(0, 24)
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
          assertTapAllowed(popup, elements)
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
        case 'pick_media': {
          const [mediaFileName = ''] = requireUpload().mediaFileNames
          const byFileName = new RegExp(mediaFileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
          const video = await find(
            (elements) =>
              elements.find((element) => isTappable(element) && byFileName.test(elementHaystack(element))) ??
              (action.target
                ? matchTarget(
                    elements,
                    action.target,
                    (element) => isTappable(element) && !isCameraGalleryTile(element),
                  )
                : findFirstGalleryVideo(elements, run.platform, [byFileName])),
            findTimeoutMs,
            'Video yang baru disalin tidak terlihat di galeri',
          )
          await tap(video)
          return undefined
        }
        case 'pick_photos': {
          const { mediaFileNames, album } = requireUpload()
          const count = mediaFileNames.length
          const tiles = await find(
            (elements) => findPhotoTiles(elements, action.target, count),
            findTimeoutMs,
            `Album ${album} harus terbuka dan berisi tepat ${count} foto`,
          )
          for (let index = action.firstPicked ? 1 : 0; index < count; index += 1) {
            // A tray with the chosen photos can push the grid, so look again before every press.
            const current = index === 0 ? tiles : (findPhotoTiles(await look(), action.target, count) ?? tiles)
            await tap(current[index])
            await delay(stepDelayMs, signal)
          }
          const after = await look()
          const picked = readPickedCount(after)
          if (picked !== null && picked !== count) {
            throw new FlowStepError(`Terpilih ${picked} foto, seharusnya ${count}`)
          }
          // Some apps write 1, 2, 3 on the tiles, which proves the order of the slides.
          findPhotoTiles(after, action.target, count)?.forEach((tile, index) => {
            const shown = /^\d{1,2}$/.exec(tile.text.trim())?.[0]
            if (shown && Number(shown) !== index + 1) {
              throw new FlowStepError(`Foto ke-${index + 1} terpilih sebagai nomor ${shown}`)
            }
          })
          return `${count} foto`
        }
        case 'type_caption': {
          const { caption } = requireUpload()
          if (!caption.trim()) return 'Tanpa caption'
          // A page that is still opening swallows the first tap, and the text with it.
          for (let attempt = 0; ; attempt += 1) {
            const { element } = await findOnScreen(action.target)
            await tap(element)
            await delay(stepDelayMs, signal)
            await type(caption, false, 'Caption tidak bisa diketik')
            if (attempt === 1) return undefined
            // Typing again over a caption that is only slow to appear would post it twice in a row.
            for (let wait = 0; wait < 2; wait += 1) {
              await delay(stepDelayMs, signal)
              if (showsCaption(await look(), caption, 8)) return undefined
            }
          }
        }
        case 'type_product': {
          const { element } = await findOnScreen(action.target)
          await tap(element)
          await delay(stepDelayMs, signal)
          await type(productName, true, 'Nama produk tidak bisa diketik')
          return productName
        }
        case 'tap_product': {
          const { element, title, elements } = await find(
            (list) => {
              // The search box repeats the product name; only a result may be picked.
              const results = list.filter((item) => !/edittext/i.test(item.type))
              const title = pickProductTitle(results, productName)
              if (!title) return null
              if (!action.target) return isTappable(title) ? { element: title, title, elements: list } : null
              const buttons = action.target
                .map(compileCalibrationMatcher)
                .map((matcher) =>
                  results.filter((item) => isTappable(item) && matchesCompiledMatcher(item, matcher)),
                )
                .find((matches) => matches.length > 0)
              if (!buttons) return null
              const distance = (item: ScreenElement) => Math.abs((item.y ?? 0) - (title.y ?? 0))
              const [closest] = [...buttons].sort((a, b) => distance(a) - distance(b))
              return { element: closest, title, elements: list }
            },
            findTimeoutMs,
            `Produk "${productName}" tidak ditemukan`,
          )
          if (action.target) assertTapAllowed(element, elements)
          await tap(element)
          // Shows people which shop's product was taken, not only what was asked for.
          return (title.text || title.label).trim().slice(0, 120)
        }
        case 'publish': {
          const { element, elements } = await findOnScreen(action.target)
          assertCaptionVisible(elements, requireUpload().caption)
          publishButton = element
          return 'Tombol Posting siap, tidak ditekan'
        }
      }
    }

    /** Progress is for people watching; losing one update must not fail the run. */
    const notify: FlowStepListener = async (...update) => {
      await hooks?.onStep?.(...update).catch(() => {})
    }

    type Failure = Pick<MobileFlowOutcome, 'failedStepId' | 'stepFault' | 'message' | 'screenshot' | 'screen'>
    let failure: Failure | null = null

    /** Returns false when the flow has to stop here. */
    async function play(step: MobileFlowStep, productName: string): Promise<boolean> {
      const settle = async (status: FlowStepResult['status'], message?: string) => {
        results.set(step.id, { id: step.id, status, ...(message ? { message } : {}) })
        await notify(step.id, status, message)
      }
      try {
        signal?.throwIfAborted()
        currentStepId = step.id
        await notify(step.id, 'running', productName || undefined)
        const message = await perform(step.action, productName)
        if (stepDelayMs > 0) await delay(stepDelayMs, signal)
        await settle('ok', message)
        return true
      } catch (error) {
        const stepFault = error instanceof FlowStepError
        const message = sanitizeErrorMessage(error, 'Langkah ini gagal dijalankan').slice(0, 280)
        if (stepFault && step.optional) {
          await settle('skipped', message)
          return true
        }
        await settle('failed', message)
        const screenshot = stepFault
          ? await options?.captureFailureScreenshot?.(serial).catch(() => undefined)
          : undefined
        const screen = stepFault ? describeScreen(lastSeen) : ''
        failure = {
          failedStepId: step.id,
          stepFault,
          message,
          ...(screenshot ? { screenshot } : {}),
          ...(screen ? { screen } : {}),
        }
        return false
      }
    }

    const productNames = run.upload?.productNames.map((name) => name.trim()).filter(Boolean) ?? []
    const repeated = run.steps.filter((step) => step.each)
    playing: for (const step of run.steps) {
      if (!step.each) {
        if (!(await play(step, ''))) break
        continue
      }
      // The whole neighbouring group runs once per product, started by its first step.
      if (step !== repeated[0]) continue
      for (const productName of productNames) {
        for (const productStep of repeated) {
          if (!(await play(productStep, productName))) break playing
        }
      }
    }

    // `failure` is only assigned inside `play`, which control-flow analysis cannot see.
    const failed = failure as Failure | null
    return {
      outcome: {
        ok: failed === null,
        steps: [...results.values()],
        metrics,
        stepFault: false,
        ...(failed ?? {}),
      },
      publishButton,
    }
  }
}

/** Reads the numbers of one published post and leaves the phone on its home screen. */
export function createMobileFlowRunner(
  invokeTool: MobileToolInvoker,
  options?: FlowEngineOptions,
): MobileFlowRunner {
  const play = createFlowPlayer(invokeTool, options)
  return async (run, hooks) => {
    const { outcome } = await play({ ...run, kind: 'read_metrics' }, hooks)
    await invokeTool(run.deviceSerial, 'mobile_press_button', { button: 'HOME' }).catch(() => {})
    return outcome
  }
}

/**
 * Fills the composer with a stored upload flow and stops in front of the publish button.
 * The upload driver owns everything around it: the right account, and pressing the button.
 */
export function createUploadFlowPreparer(
  invokeTool: MobileToolInvoker,
  options?: FlowEngineOptions,
): UploadFlowPreparer {
  const play = createFlowPlayer(invokeTool, options)
  return async (job, mediaFileNames, session, signal) => {
    const album = deviceAlbumName(job.expectedUsername)
    const { outcome, publishButton } = await play(
      {
        kind: session.steps.some((step) => step.action.do === 'pick_photos') ? 'upload_photos' : 'upload_post',
        platform: job.platform,
        deviceName: job.deviceName,
        deviceSerial: job.deviceSerial,
        steps: session.steps.map((step) => withAlbum(step, album)),
        upload: {
          caption: job.caption,
          productNames: flowNeedsProducts(job.platform) ? job.productNames : [],
          mediaFileNames,
          album,
        },
      },
      { signal, onStep: session.onStep },
    )
    const target = session.steps.flatMap((step) => (step.action.do === 'publish' ? step.action.target : []))
    return {
      outcome,
      publishButton,
      findPublishButton: (elements) => matchTarget(elements, target, isTappable),
    }
  }
}
