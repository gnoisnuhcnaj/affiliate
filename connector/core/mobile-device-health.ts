import { DEVICE_UPLOAD_BASE_DIR } from '../protocol/mobile-upload-media'
import type { AdbCommandRunner } from './mobile-media-transfer'

const DEVICE_SERIAL_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/

export const MIN_UPLOAD_FREE_STORAGE_MB = 250

export interface AndroidDeviceTelemetry {
  serial: string
  batteryPercent: number | null
  freeStorageMb: number | null
  screenLocked: boolean | null
}

function assertValidSerial(serial: string): string {
  if (!DEVICE_SERIAL_PATTERN.test(serial) || serial.startsWith('-')) {
    throw new Error('Invalid Android device serial')
  }
  return serial
}

/** Parse battery percentage (`0..100`) from `dumpsys battery` output. */
export function parseBatteryPercent(dumpsysOutput: string): number | null {
  const levelMatch = /\blevel:\s*(\d{1,3})\b/i.exec(dumpsysOutput)
  if (!levelMatch) return null
  const level = Number(levelMatch[1])
  if (!Number.isFinite(level) || level < 0) return null
  const scaleMatch = /\bscale:\s*(\d{1,3})\b/i.exec(dumpsysOutput)
  const scale = scaleMatch ? Number(scaleMatch[1]) : 100
  if (Number.isFinite(scale) && scale > 0 && scale !== 100) {
    return Math.max(0, Math.min(100, Math.round((level / scale) * 100)))
  }
  return Math.max(0, Math.min(100, Math.round(level)))
}

/** Parse available storage in MB from POSIX `df -k /data` output. */
export function parseFreeStorageMb(dfOutput: string): number | null {
  const lines = dfOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^filesystem\b/i.test(line))
  for (const line of lines) {
    const columns = line.split(/\s+/)
    // Standard `df -k`: Filesystem 1K-blocks Used Available Use% Mounted
    if (columns.length >= 4 && /^\d+$/.test(columns[3] ?? '')) {
      const availKb = Number(columns[3])
      if (Number.isFinite(availKb) && availKb >= 0) {
        return Math.floor(availKb / 1024)
      }
    }
  }
  return null
}

/** Parse lockscreen / keyguard state from `dumpsys window policy` output. */
export function parseScreenLocked(windowPolicyOutput: string): boolean | null {
  if (
    /\b(?:mShowingLockscreen|isStatusBarKeyguard|mDreamingLockscreen)\s*=\s*true\b/i.test(
      windowPolicyOutput,
    ) ||
    /KeyguardServiceDelegate[\s\S]{0,160}\bshowing\s*=\s*true\b/i.test(windowPolicyOutput)
  ) {
    return true
  }
  if (
    /\b(?:mShowingLockscreen|isStatusBarKeyguard)\s*=\s*false\b/i.test(windowPolicyOutput) ||
    /KeyguardServiceDelegate[\s\S]{0,160}\bshowing\s*=\s*false\b/i.test(windowPolicyOutput)
  ) {
    return false
  }
  return null
}

/**
 * Best-effort read-only health probe for a connected Android phone via ADB.
 * Individual shell errors degrade gracefully to `null` so telemetry never blocks scheduling.
 */
export async function probeAndroidDeviceTelemetry(
  runAdb: AdbCommandRunner,
  serial: string,
  signal?: AbortSignal,
): Promise<AndroidDeviceTelemetry> {
  const validSerial = assertValidSerial(serial)
  const [batteryRes, storageRes, lockRes] = await Promise.all([
    runAdb(['-s', validSerial, 'shell', 'dumpsys', 'battery'], { timeoutMs: 8_000, signal }).catch(
      () => ({ stdout: '', stderr: '' }),
    ),
    runAdb(['-s', validSerial, 'shell', 'df', '-k', '/data'], { timeoutMs: 8_000, signal }).catch(
      () => ({ stdout: '', stderr: '' }),
    ),
    runAdb(['-s', validSerial, 'shell', 'dumpsys', 'window', 'policy'], {
      timeoutMs: 8_000,
      signal,
    }).catch(() => ({ stdout: '', stderr: '' })),
  ])

  return {
    serial: validSerial,
    batteryPercent: parseBatteryPercent(batteryRes.stdout),
    freeStorageMb: parseFreeStorageMb(storageRes.stdout),
    screenLocked: parseScreenLocked(lockRes.stdout),
  }
}

/**
 * Wake a sleeping office Android phone, enable USB keep-awake, swipe away a non-PIN lockscreen,
 * and verify sufficient free storage before pushing media or opening social apps.
 */
export async function wakeAndPrepareAndroidDevice(
  runAdb: AdbCommandRunner,
  serial: string,
  options?: {
    minFreeStorageMb?: number
    checkStorage?: boolean
    signal?: AbortSignal
  },
): Promise<
  | { ok: true; telemetry: AndroidDeviceTelemetry }
  | { ok: false; failureCode: string; failureMessage: string; telemetry: AndroidDeviceTelemetry }
> {
  const validSerial = assertValidSerial(serial)
  const signal = options?.signal

  await runAdb(['-s', validSerial, 'shell', 'input', 'keyevent', '224'], {
    timeoutMs: 8_000,
    signal,
  }).catch(() => {})
  await runAdb(['-s', validSerial, 'shell', 'svc', 'power', 'stayon', 'usb'], {
    timeoutMs: 8_000,
    signal,
  }).catch(() => {})

  let telemetry = await probeAndroidDeviceTelemetry(runAdb, validSerial, signal)
  if (telemetry.screenLocked === true) {
    // Attempt non-PIN swipe-up dismiss once, then re-verify lockscreen state.
    await runAdb(['-s', validSerial, 'shell', 'input', 'swipe', '540', '1800', '540', '500', '300'], {
      timeoutMs: 8_000,
      signal,
    }).catch(() => {})
    const recheck = await runAdb(['-s', validSerial, 'shell', 'dumpsys', 'window', 'policy'], {
      timeoutMs: 8_000,
      signal,
    }).catch(() => ({ stdout: '', stderr: '' }))
    const stillLocked = parseScreenLocked(recheck.stdout)
    telemetry = { ...telemetry, screenLocked: stillLocked }
    if (stillLocked === true) {
      return {
        ok: false,
        failureCode: 'device_pin_locked',
        failureMessage:
          'Layar HP masih terkunci PIN/Pola — matikan kunci layar pada HP kantor atau buka kunci terlebih dahulu',
        telemetry,
      }
    }
  }

  const minFreeMb = options?.minFreeStorageMb ?? MIN_UPLOAD_FREE_STORAGE_MB
  if (
    options?.checkStorage !== false &&
    telemetry.freeStorageMb !== null &&
    telemetry.freeStorageMb < minFreeMb
  ) {
    return {
      ok: false,
      failureCode: 'device_storage_low',
      failureMessage: `Penyimpanan HP tersisa ${telemetry.freeStorageMb} MB (minimal ${minFreeMb} MB) — bersihkan ruang penyimpanan HP`,
      telemetry,
    }
  }

  return { ok: true, telemetry }
}

/**
 * Sweep abandoned upload staging files on `/sdcard/DCIM/LivouUpload` left behind by prior
 * power outages or interrupted USB transfers, and purge stale MediaStore thumbnails.
 */
export async function sweepOrphanRemoteUploadDirs(
  runAdb: AdbCommandRunner,
  serial: string,
  signal?: AbortSignal,
): Promise<void> {
  const validSerial = assertValidSerial(serial)
  await runAdb(['-s', validSerial, 'shell', 'rm', '-rf', DEVICE_UPLOAD_BASE_DIR], {
    timeoutMs: 20_000,
    signal,
  }).catch(() => {})
  await runAdb(['-s', validSerial, 'shell', 'mkdir', '-p', DEVICE_UPLOAD_BASE_DIR], {
    timeoutMs: 10_000,
    signal,
  }).catch(() => {})
  await runAdb(
    [
      '-s',
      validSerial,
      'shell',
      'content',
      'delete',
      '--uri',
      'content://media/external/file',
      '--where',
      `_data LIKE '${DEVICE_UPLOAD_BASE_DIR}/%'`,
    ],
    { timeoutMs: 15_000, signal },
  ).catch(() => {})
}

/** Best-effort read of primary clipboard text via Android 11+ `cmd clipboard` for permalink capture. */
export async function readAndroidClipboardText(
  runAdb: AdbCommandRunner,
  serial: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const validSerial = assertValidSerial(serial)
  try {
    const res = await runAdb(
      ['-s', validSerial, 'shell', 'cmd', 'clipboard', 'get-primary-clip'],
      { timeoutMs: 6_000, signal },
    )
    const trimmed = res.stdout.trim()
    return trimmed.length > 0 ? trimmed : null
  } catch {
    return null
  }
}
