import { z } from 'zod'

/** Browser arguments deliberately omit device and replace host paths with artifact references. */
export const MOBILE_TOOL_CONTRACT_VERSION = 'mobile-mcp-1.0.17-control-v2-batch'
const number = z.coerce.number().finite()
const coordinate = number.min(0)
const text = z.string().max(65_536)
const identifier = z.string().min(1).max(200)
const filename = (extension: RegExp) => z.string().min(1).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/).regex(extension)
const size = { maxSize: z.number().int().positive().max(8192).optional(), scale: z.number().gt(0).max(1).optional() }
const point = { x: coordinate.optional(), y: coordinate.optional(), ref: z.string().min(1).max(100).optional() }
const empty = z.object({}).strict()
const app = z.object({ packageName: identifier }).strict()
const tap = z.object(point).strict().refine(value => value.ref !== undefined || value.x !== undefined && value.y !== undefined, 'Provide ref or both x and y')
const scope = (schema: z.ZodType, description: string, options: { host?: boolean; artifact?: boolean; confirmation?: boolean; lifecycle?: boolean } = {}) => ({ schema, description, ...options })

export const MOBILE_TOOLS = {
  mobile_list_available_devices: scope(empty, 'Daftar perangkat lokal', { host: true }),
  mobile_login_to_cloud_provider: scope(empty, 'Login cloud melalui device code', { host: true, confirmation: true, lifecycle: true }),
  mobile_list_remote_devices: scope(empty, 'Katalog perangkat cloud', { host: true }),
  mobile_allocate_remote_device: scope(z.object({ platform: z.enum(['ios', 'android']), name: identifier.optional(), version: z.array(identifier).max(20).optional(), type: z.literal('real').optional(), wait: z.boolean().optional(), timeoutSeconds: number.int().positive().max(900).optional() }).strict(), 'Reservasi perangkat cloud (dapat berbayar)', { host: true, confirmation: true, lifecycle: true }),
  mobile_release_remote_device: scope(empty, 'Lepas reservasi dan hapus state cloud', { confirmation: true, lifecycle: true }),
  mobile_list_apps: scope(empty, 'Daftar aplikasi'),
  mobile_get_foreground_app: scope(empty, 'Aplikasi aktif'),
  mobile_launch_app: scope(z.object({ packageName: identifier, locale: identifier.optional() }).strict(), 'Buka aplikasi'),
  mobile_terminate_app: scope(app, 'Hentikan aplikasi'),
  mobile_clear_app_data: scope(app, 'Hapus data aplikasi', { confirmation: true }),
  mobile_install_app: scope(z.object({ artifactId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/) }).strict(), 'Pasang aplikasi dari artifact', { artifact: true, confirmation: true }),
  mobile_uninstall_app: scope(app, 'Hapus aplikasi', { confirmation: true }),
  mobile_get_screen_size: scope(empty, 'Ukuran layar'),
  mobile_click_on_screen_at_coordinates: scope(tap, 'Tap koordinat atau ref'),
  mobile_double_tap_on_screen: scope(tap, 'Double tap koordinat atau ref'),
  mobile_long_press_on_screen_at_coordinates: scope(z.object({ ...point, duration: number.min(1).max(10_000).optional() }).strict().refine(value => value.ref !== undefined || value.x !== undefined && value.y !== undefined, 'Provide ref or both x and y'), 'Long press'),
  mobile_list_elements_on_screen: scope(z.object({ format: z.enum(['text', 'json', 'raw']).default('text') }).strict(), 'Elemen layar dan ref'),
  mobile_press_button: scope(z.object({ button: identifier }).strict(), 'Tekan tombol perangkat'),
  mobile_open_url: scope(z.object({ url: z.string().max(8192).url().refine(value => /^https?:\/\//i.test(value), 'Only HTTP(S) URLs supported') }).strict(), 'Buka URL HTTP(S)'),
  mobile_swipe_on_screen: scope(z.object({ direction: z.enum(['up', 'down', 'left', 'right']), x: coordinate.optional(), y: coordinate.optional(), distance: number.min(1).optional() }).strict().refine(value => (value.x === undefined) === (value.y === undefined), 'Provide both x and y or neither'), 'Swipe layar'),
  mobile_type_keys: scope(z.object({ text, submit: z.boolean().optional() }).strict(), 'Ketik pada input aktif'),
  mobile_save_screenshot: scope(z.object({ filename: filename(/\.(png|jpg|jpeg)$/i), ...size }).strict(), 'Simpan screenshot sebagai artifact', { artifact: true }),
  mobile_take_screenshot: scope(z.object(size).strict(), 'Screenshot beserta metadata koordinat'),
  mobile_set_orientation: scope(z.object({ orientation: z.enum(['portrait', 'landscape']) }).strict(), 'Ubah orientasi'),
  mobile_get_orientation: scope(empty, 'Baca orientasi'),
  mobile_fold_device: scope(z.object({ posture: z.enum(['folded', 'half-open', 'open']).optional(), angle: z.number().min(0).max(180).optional() }).strict().refine(value => (value.posture === undefined) !== (value.angle === undefined), 'Provide exactly one posture or angle'), 'Postur perangkat foldable'),
  mobile_set_location: scope(z.object({ latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional() }).strict().refine(value => (value.latitude === undefined) === (value.longitude === undefined), 'Provide both latitude and longitude or neither'), 'Atur atau reset lokasi'),
  mobile_clipboard: scope(z.object({ text: text.optional() }).strict(), 'Baca atau tulis clipboard'),
  mobile_get_device_logs: scope(z.object({ limit: z.number().int().min(1).max(10_000).default(100), filter: z.array(z.string().max(1024).regex(/^(pid|process|tag|level|subsystem|category|message)!?=.+$/)).max(32).default([]), filename: filename(/\.(log|txt|jsonl)$/i).optional() }).strict(), 'Log perangkat'),
  mobile_start_screen_recording: scope(z.object({ filename: filename(/\.mp4$/i).optional(), timeLimit: number.positive().max(120) }).strict(), 'Mulai recording dengan batas waktu', { artifact: true, lifecycle: true }),
  mobile_stop_screen_recording: scope(empty, 'Hentikan recording dan ambil artifact', { artifact: true, lifecycle: true }),
  mobile_list_crashes: scope(empty, 'Daftar crash report'),
  mobile_get_crash: scope(z.object({ id: identifier }).strict(), 'Baca crash report'),
  mobile_batch_commands: scope(z.object({ steps: z.array(z.object({ name: identifier, arguments: z.record(z.string(), z.unknown()) }).strict()).min(1).max(100), stopOnError: z.boolean().optional(), listElementsAtEnd: z.boolean().optional() }).strict(), 'Batch berurutan dengan checkpoint per langkah'),
} as const
export type MobileToolName = keyof typeof MOBILE_TOOLS
export function isMobileToolName(name: string): name is MobileToolName { return Object.hasOwn(MOBILE_TOOLS, name) }
export function parseMobileToolArguments(name: string, input: unknown): Record<string, unknown> {
  if (!isMobileToolName(name)) throw new Error('Unknown Mobile MCP tool')
  const args = MOBILE_TOOLS[name].schema.parse(input) as Record<string, unknown>
  if (new TextEncoder().encode(JSON.stringify(args)).length > 32 * 1024) throw new Error('Tool arguments too large')
  if (name === 'mobile_batch_commands') {
    const steps = args.steps as Array<{ name: string; arguments: Record<string, unknown> }>
    args.steps = steps.map(step => {
      if (step.name === 'mobile_batch_commands' || step.name === 'mobile_take_screenshot') throw new Error('Tool not supported inside batch')
      return { name: step.name, arguments: parseMobileToolArguments(step.name, step.arguments) }
    })
  }
  return args
}
export function assertDeviceCommandReady(name: string, input: unknown): Record<string, unknown> {
  const args = parseMobileToolArguments(name, input)
  if (!isMobileToolName(name)) throw new Error('Unknown Mobile MCP tool')
  if (name === 'mobile_batch_commands') {
    for (const step of args.steps as Array<{ name: string; arguments: Record<string, unknown> }>) assertDeviceCommandReady(step.name, step.arguments)
    return args
  }
  const tool = MOBILE_TOOLS[name]
  if (tool.host || tool.artifact || tool.lifecycle || tool.confirmation || 'filename' in args) throw new Error('Dedicated tool executor not ready')
  return args
}
/** Artifact and batch tools require their dedicated executor, never raw upstream dispatch. */
export function prepareMobileToolCall(name: string, input: unknown, serial?: string) {
  const args = parseMobileToolArguments(name, input)
  if (!isMobileToolName(name)) throw new Error('Unknown Mobile MCP tool')
  const tool = MOBILE_TOOLS[name]
  if (tool.artifact || name === 'mobile_batch_commands' || 'filename' in args) throw new Error('Dedicated artifact/batch executor required')
  if (tool.host) return { name, arguments: args }
  if (!serial || !/^[A-Za-z0-9_.:-]{1,128}$/.test(serial)) throw new Error('Explicit device required')
  return { name, arguments: { ...args, device: serial } }
}
