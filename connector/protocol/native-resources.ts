import path from 'node:path'
import { z } from 'zod'

export type NativeResource =
  | { kind: 'device'; device: string }
  | { kind: 'host-inventory' }
  | { kind: 'cloud-account' }
  | { kind: 'cloud-allocation' }
  | { kind: 'cloud-release'; device: string }
  | { kind: 'file'; mode: 'read' | 'write'; path: string }
  | { kind: 'recording'; device: string }
  | { kind: 'native-extension'; tool: string }

const object = z.record(z.string(), z.unknown())
const text = z.string().min(1)
const deviceTools = new Set([
  'mobile_list_apps', 'mobile_get_foreground_app', 'mobile_launch_app', 'mobile_terminate_app',
  'mobile_clear_app_data', 'mobile_install_app', 'mobile_uninstall_app', 'mobile_get_screen_size',
  'mobile_click_on_screen_at_coordinates', 'mobile_double_tap_on_screen', 'mobile_long_press_on_screen_at_coordinates',
  'mobile_list_elements_on_screen', 'mobile_press_button', 'mobile_open_url', 'mobile_swipe_on_screen',
  'mobile_type_keys', 'mobile_save_screenshot', 'mobile_take_screenshot', 'mobile_set_orientation',
  'mobile_fold_device', 'mobile_set_location', 'mobile_clipboard', 'mobile_get_device_logs',
  'mobile_get_orientation', 'mobile_start_screen_recording', 'mobile_stop_screen_recording',
  'mobile_list_crashes', 'mobile_get_crash',
])

/** Resource interpretation for the pinned runtime, NOT a replacement native argument schema.
 * Unknown tools remain discoverable and require explicit extension authorization rather than
 * being silently treated as safe. Native arguments are not rewritten by this inspection.
 */
export function nativeCommandResources(name: string, input: Record<string, unknown>): NativeResource[] {
  const args = object.parse(input)
  if (name === 'mobile_batch_commands') {
    const device = text.parse(args.device)
    const steps = z.array(z.object({ name: text, arguments: object })).min(1).parse(args.steps)
    const resources: NativeResource[] = [{ kind: 'device', device }]
    for (const step of steps) {
      // These two prohibitions are upstream semantics, not an application subset.
      if (step.name === name || step.name === 'mobile_take_screenshot') throw new Error('Unsupported native batch step')
      resources.push(...nativeCommandResources(step.name, { device, ...step.arguments }))
    }
    return resources
  }
  if (name === 'mobile_list_available_devices') return [{ kind: 'host-inventory' }]
  if (name === 'mobile_login_to_cloud_provider' || name === 'mobile_list_remote_devices') return [{ kind: 'cloud-account' }]
  if (name === 'mobile_allocate_remote_device') return [{ kind: 'cloud-account' }, { kind: 'cloud-allocation' }]
  if (name === 'mobile_release_remote_device') return [{ kind: 'cloud-account' }, { kind: 'cloud-release', device: text.parse(args.device) }]
  if (!deviceTools.has(name)) return [{ kind: 'native-extension', tool: name }]
  const device = text.parse(args.device)
  const resources: NativeResource[] = [{ kind: 'device', device }]
  if (name === 'mobile_install_app') resources.push({ kind: 'file', mode: 'read', path: text.parse(args.path) })
  if (name === 'mobile_save_screenshot') resources.push({ kind: 'file', mode: 'write', path: text.parse(args.saveTo) })
  if (name === 'mobile_get_device_logs' && args.saveTo !== undefined) resources.push({ kind: 'file', mode: 'write', path: text.parse(args.saveTo) })
  if (name === 'mobile_start_screen_recording' || name === 'mobile_stop_screen_recording') {
    resources.push({ kind: 'recording', device })
    if (name === 'mobile_start_screen_recording' && args.output !== undefined) resources.push({ kind: 'file', mode: 'write', path: text.parse(args.output) })
  }
  return resources
}

/** Normalize only for permission matching. Dispatch still receives the original native path.
 * Windows ambiguous paths/ADS/network shares/device paths cannot identify a private local file.
 */
export function nativeFileIdentity(value: string, cwd: string, platform: 'win32' | 'posix'): string {
  if (!value || /[\x00-\x1f\x7f]/.test(value) || !cwd) throw new Error('Invalid native file path')
  const api = platform === 'win32' ? path.win32 : path.posix
  if (!api.isAbsolute(cwd)) throw new Error('Absolute trusted native working directory required')
  if (platform === 'win32') {
    const normalized = value.replaceAll('/', '\\')
    if (/^[\\]/.test(normalized) || /^[A-Za-z]:(?!\\)/.test(normalized) || normalized.replace(/^[A-Za-z]:/, '').includes(':')) throw new Error('Ambiguous or remote Windows path')
    for (const part of normalized.replace(/^[A-Za-z]:\\/, '').split('\\')) {
      if (part === '.' || part === '..' || part === '') continue
      if (/[<>"|?*]/.test(part) || /[. ]$/.test(part) || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part)) throw new Error('Unsafe Windows path component')
    }
  }
  const result = api.resolve(cwd, value)
  return platform === 'win32' ? result.toLowerCase() : result
}
