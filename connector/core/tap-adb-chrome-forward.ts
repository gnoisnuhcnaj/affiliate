import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { createTapChromeObserver } from './tap-chrome-observer'
import type { MobileMcpReadOnly } from './mobile-mcp'
import { z } from 'zod'

const foregroundResult = z.object({
  isError: z.literal(false).optional(),
  content: z.tuple([z.object({ type: z.literal('text'), text: z.string().max(1024) })]),
})

/** Use a separate readback session: the tap adapter holds its own exclusive lock during dispatch. */
export function createTapForegroundReader(readback: Pick<MobileMcpReadOnly, 'invokeTool'>, selectedSerial: string) {
  return async (serial: string, signal: AbortSignal) => {
    signal.throwIfAborted()
    if (serial !== selectedSerial) throw new Error('Foreground reader device mismatch')
    const result = foregroundResult.parse(await readback.invokeTool('mobile_get_foreground_app', {}, {
      serial, authorize: async () => signal.throwIfAborted(),
    }, signal))
    signal.throwIfAborted()
    const match = /^Foreground app: [^\r\n()]+ \(([A-Za-z0-9_.]+)\)(?:, activity: [A-Za-z0-9_.$]+)?$/.exec(result.content[0].text)
    if (!match || match[0] !== result.content[0].text) throw new Error('Unexpected foreground result')
    return match[1]
  }
}

const execute = promisify(execFile)
const socket = 'localabstract:chrome_devtools_remote'
type RunAdb = (args: readonly string[]) => Promise<string>

/** The executable is the locally approved Platform Tools binary, never supplied by a job. */
export function localTapAdb(adbExecutable: string): RunAdb {
  if (!path.isAbsolute(adbExecutable) || path.basename(adbExecutable).toLowerCase() !== 'adb.exe' || adbExecutable.startsWith('\\\\')) throw new Error('Expected a local adb.exe')
  return async args => {
    try {
      const { stdout } = await execute(adbExecutable, ['-H', '127.0.0.1', '-P', '5037', ...args], { shell: false, windowsHide: true, timeout: 5000, maxBuffer: 32 * 1024 })
      return stdout
    } catch { throw new Error('Local ADB Chrome forwarding unavailable') }
  }
}

/** Open and clean up one temporary forward without modifying any other mapping. */
export async function withTapChromeForward<T>(runAdb: RunAdb, serial: string, signal: AbortSignal, run: (port: number, assertForward: () => Promise<void>) => Promise<T>) {
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(serial) || serial.startsWith('-')) throw new Error('Invalid selected Android serial')
  signal.throwIfAborted()
  const output = (await runAdb(['-s', serial, 'forward', '--no-rebind', 'tcp:0', socket])).trim()
  const port = Number(output)
  if (!/^[1-9]\d{3,4}$/.test(output) || port < 1024 || port > 65535) throw new Error('ADB did not return an allocated port; inspect local forwards')
  const local = `tcp:${port}`
  const ownsForward = async () => {
    const rows = (await runAdb(['forward', '--list'])).split(/\r?\n/).map(line => line.trim().split(/\s+/)).filter(row => row[1] === local)
    return rows.length === 1 && rows[0].length === 3 && rows[0][0] === serial && rows[0][2] === socket
  }
  const assertForward = async () => {
    signal.throwIfAborted()
    if (!await ownsForward()) throw new Error('Chrome forward does not belong to the selected device')
    signal.throwIfAborted()
  }
  try {
    await assertForward()
    return await run(port, assertForward)
  } finally {
    if (await ownsForward()) await runAdb(['-s', serial, 'forward', '--remove', local])
  }
}

/** Keep the browser observer inside the lifetime of the exact-device forward. */
export function withTapChromeFixture<T>(options: {
  adb: RunAdb
  selectedSerial: string
  expectedUrl: string
  foregroundPackage: (serial: string, signal: AbortSignal) => Promise<string>
  signal: AbortSignal
}, run: (check: ReturnType<typeof createTapChromeObserver>) => Promise<T>) {
  // Reject invalid fixture configuration before opening any forward.
  createTapChromeObserver({ ...options, debugPort: 1024 })
  return withTapChromeForward(options.adb, options.selectedSerial, options.signal, async (debugPort, assertForward) => {
    const observe = createTapChromeObserver({ ...options, debugPort })
    const lifetime = new AbortController()
    try {
      return await run(async (serial, signal) => {
        const combined = AbortSignal.any([options.signal, lifetime.signal, signal])
        combined.throwIfAborted()
        await assertForward()
        await observe(serial, combined)
        await assertForward()
        combined.throwIfAborted()
      })
    } finally {
      lifetime.abort()
    }
  })
}
