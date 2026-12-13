import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, open, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import {
  MAX_MEDIA_ITEM_BYTES,
  buildDeviceMediaFileName,
  deviceMediaFilePath,
  deviceUploadDirectory,
  mobileUploadManifestSchema,
  safeJobFolderSegment,
} from '../protocol/mobile-upload-media'

const BRIDGE_CREDENTIAL_PATTERN = /^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/
const DEVICE_SERIAL_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/
const QUEUE_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/
const MANIFEST_RESPONSE_LIMIT = 256 * 1024

export interface AdbCommandRunner {
  (
    args: readonly string[],
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<{ stdout: string; stderr: string }>
}

export interface StagedMediaItem {
  index: number
  objectKey: string
  kind: 'photo' | 'video'
  fileName: string
  localPath: string
  remotePath: string
  bytes: number
  sha256: string
}

export interface StagedJobMedia {
  jobId: string
  queueId: string
  deviceSerial: string
  localDir: string
  remoteDir: string
  items: StagedMediaItem[]
  cleanup: (signal?: AbortSignal) => Promise<void>
}

function validateOrigin(value: string): string {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.origin !== value ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Canonical HTTPS origin required')
  }
  return url.origin
}

function validateSerial(serial: string): string {
  if (!DEVICE_SERIAL_PATTERN.test(serial) || serial.startsWith('-')) {
    throw new Error('Invalid Android device serial')
  }
  return serial
}

function validateStagingRoot(stagingRoot: string): string {
  if (!path.isAbsolute(stagingRoot) || path.parse(stagingRoot).root === path.resolve(stagingRoot)) {
    throw new Error('Absolute non-root staging directory required')
  }
  return path.resolve(stagingRoot)
}

function canonicalAndroidMediaPath(remotePath: string): string {
  return remotePath.replace(/^\/sdcard\//, '/storage/emulated/0/')
}

/** Create a shell-free ADB runner pinned to a verified `adb.exe` / `adb` binary. */
export function createAdbCommandRunner(
  adbExecutable: string,
  execImpl: typeof execFile = execFile,
): AdbCommandRunner {
  if (!path.isAbsolute(adbExecutable)) {
    throw new Error('Absolute ADB executable path required')
  }
  return (args, options) =>
    new Promise((resolve, reject) => {
      execImpl(
        adbExecutable,
        [...args],
        {
          shell: false,
          windowsHide: true,
          timeout: options?.timeoutMs ?? 30_000,
          maxBuffer: 256 * 1024,
          signal: options?.signal,
        },
        (error, stdout, stderr) => {
          if (error) {
            reject(error)
            return
          }
          resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
        },
      )
    })
}

/** Sweep abandoned local Windows staging job directories older than `maxAgeMs`. */
export async function sweepStaleLocalStaging(
  stagingRoot: string,
  maxAgeMs = 6 * 60 * 60 * 1000,
  now = Date.now(),
): Promise<number> {
  const root = validateStagingRoot(stagingRoot)
  let rootStat
  try {
    rootStat = await lstat(root)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0
    throw error
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('Staging root is not a safe directory')
  }

  const entries = await readdir(root)
  let removed = 0
  for (const name of entries) {
    try {
      safeJobFolderSegment(name)
    } catch {
      continue
    }
    const candidate = path.join(root, name)
    let stat
    try {
      stat = await lstat(candidate)
    } catch {
      continue
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) continue
    if (now - stat.mtimeMs >= maxAgeMs) {
      await rm(candidate, { recursive: true, force: true })
      removed += 1
    }
  }
  return removed
}

async function readBoundedText(
  response: Response,
  limitBytes: number,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) {
    throw new Error('Empty response body from media server')
  }
  const reader = response.body.getReader()
  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', onAbort, { once: true })
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      if (part.done) break
      total += part.value.byteLength
      if (total > limitBytes) throw new Error('Media manifest exceeds size limit')
      chunks.push(part.value)
    }
    signal.throwIfAborted()
    return Buffer.concat(chunks).toString('utf8')
  } finally {
    signal.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function streamResponseToFile(
  response: Response,
  localPath: string,
  signal: AbortSignal,
): Promise<{ bytes: number; sha256: string }> {
  if (!response.body) {
    throw new Error('Empty media download body')
  }
  const lengthHeader = response.headers.get('content-length')
  const expectedLength = lengthHeader !== null && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null
  if (expectedLength !== null && (expectedLength <= 0 || expectedLength > MAX_MEDIA_ITEM_BYTES)) {
    await response.body.cancel().catch(() => {})
    throw new Error('Media download size outside allowed bounds')
  }

  const reader = response.body.getReader()
  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', onAbort, { once: true })
  const handle = await open(localPath, 'wx', 0o600)
  const digest = createHash('sha256')
  let bytes = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.byteLength
      if (bytes > MAX_MEDIA_ITEM_BYTES) {
        throw new Error('Media download exceeds maximum size budget')
      }
      digest.update(part.value)
      await handle.writeFile(part.value)
    }
    signal.throwIfAborted()
    if (bytes === 0) {
      throw new Error('Downloaded media file is empty')
    }
    if (expectedLength !== null && bytes !== expectedLength) {
      throw new Error(`Incomplete media download (expected ${expectedLength} bytes, got ${bytes})`)
    }
    return { bytes, sha256: digest.digest('hex') }
  } finally {
    signal.removeEventListener('abort', onAbort)
    await handle.close()
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/**
 * Stages media from the authenticated bridge endpoint (Cloudflare R2 proxy) into
 * an isolated Windows temp folder, pushes it to `/sdcard/DCIM/LivouUpload/<jobId>/`,
 * verifies remote byte sizes, indexes Android MediaStore, and cleans up afterwards.
 */
export function createMobileMediaStager(options: {
  origin: string
  credential: string
  stagingRoot: string
  runAdb: AdbCommandRunner
  fetch?: typeof fetch
}) {
  const origin = validateOrigin(options.origin)
  if (!BRIDGE_CREDENTIAL_PATTERN.test(options.credential)) {
    throw new Error('Invalid bridge credential')
  }
  const stagingRoot = validateStagingRoot(options.stagingRoot)
  const send = options.fetch ?? fetch
  const runAdb = options.runAdb

  async function cleanupJobMedia(input: {
    jobId: string
    expectedSerial: string
    signal?: AbortSignal
  }): Promise<void> {
    const safeJobId = safeJobFolderSegment(input.jobId)
    const serial = validateSerial(input.expectedSerial)
    const localDir = path.join(stagingRoot, safeJobId)
    const remoteDir = deviceUploadDirectory(safeJobId)

    await rm(localDir, { recursive: true, force: true })
    await runAdb(['-s', serial, 'shell', 'rm', '-rf', remoteDir], {
      timeoutMs: 20_000,
      signal: input.signal,
    })
    // Best-effort MediaStore purge so removed files never leave ghost thumbnails in gallery pickers.
    const canonicalDir = canonicalAndroidMediaPath(remoteDir)
    await runAdb(
      [
        '-s',
        serial,
        'shell',
        'content',
        'delete',
        '--uri',
        'content://media/external/file',
        '--where',
        `_data LIKE '${canonicalDir}/%' OR _data LIKE '${remoteDir}/%'`,
      ],
      { timeoutMs: 15_000, signal: input.signal },
    ).catch(() => {})
  }

  async function stageJobMediaToDevice(input: {
    jobId: string
    queueId: string
    expectedSerial: string
    signal?: AbortSignal
  }): Promise<StagedJobMedia> {
    const safeJobId = safeJobFolderSegment(input.jobId)
    if (!QUEUE_ID_PATTERN.test(input.queueId)) {
      throw new Error('Invalid queueId')
    }
    const serial = validateSerial(input.expectedSerial)
    const externalSignal = input.signal

    await mkdir(stagingRoot, { recursive: true, mode: 0o700 })
    const rootStat = await lstat(stagingRoot)
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
      throw new Error('Staging root is not a safe directory')
    }

    const localDir = path.join(stagingRoot, safeJobId)
    const remoteDir = deviceUploadDirectory(safeJobId)
    let touchedRemote = false

    await rm(localDir, { recursive: true, force: true })
    await mkdir(localDir, { mode: 0o700 })
    const localStat = await lstat(localDir)
    if (!localStat.isDirectory() || localStat.isSymbolicLink()) {
      throw new Error('Job staging directory is not safe')
    }

    try {
      const manifestDeadline = AbortSignal.any([
        AbortSignal.timeout(20_000),
        ...(externalSignal ? [externalSignal] : []),
      ])
      const manifestUrl = `${origin}/api/internal-mobile-upload/media?queueId=${encodeURIComponent(input.queueId)}`
      const manifestRes = await send(manifestUrl, {
        method: 'GET',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: manifestDeadline,
        headers: { Authorization: `Bearer ${options.credential}` },
      })
      if (!manifestRes.ok) {
        await manifestRes.body?.cancel().catch(() => {})
        throw new Error(`Media manifest request rejected (HTTP ${manifestRes.status})`)
      }
      const manifestText = await readBoundedText(manifestRes, MANIFEST_RESPONSE_LIMIT, manifestDeadline)
      const manifest = mobileUploadManifestSchema.parse(JSON.parse(manifestText))
      if (manifest.queueId !== input.queueId) {
        throw new Error('Media manifest queueId mismatch')
      }
      if (manifest.deviceSerial !== serial) {
        throw new Error('Media manifest device serial mismatch')
      }

      const downloaded: Array<{
        index: number
        objectKey: string
        kind: 'photo' | 'video'
        fileName: string
        localPath: string
        bytes: number
        sha256: string
      }> = []

      for (const item of manifest.items) {
        externalSignal?.throwIfAborted()
        const expectedFileName = buildDeviceMediaFileName(item.index, item.objectKey)
        if (item.fileName !== expectedFileName) {
          throw new Error('Unexpected media filename in manifest')
        }
        if (!item.downloadPath.startsWith('/api/internal-mobile-upload/media?')) {
          throw new Error('Untrusted media download path in manifest')
        }
        const downloadDeadline = AbortSignal.any([
          AbortSignal.timeout(180_000),
          ...(externalSignal ? [externalSignal] : []),
        ])
        const mediaRes = await send(`${origin}${item.downloadPath}`, {
          method: 'GET',
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          signal: downloadDeadline,
          headers: { Authorization: `Bearer ${options.credential}` },
        })
        if (!mediaRes.ok) {
          await mediaRes.body?.cancel().catch(() => {})
          throw new Error(`Media download rejected (HTTP ${mediaRes.status})`)
        }
        const localPath = path.join(localDir, item.fileName)
        const { bytes, sha256 } = await streamResponseToFile(mediaRes, localPath, downloadDeadline)
        downloaded.push({
          index: item.index,
          objectKey: item.objectKey,
          kind: item.kind,
          fileName: item.fileName,
          localPath,
          bytes,
          sha256,
        })
      }

      const state = await runAdb(['-s', serial, 'get-state'], {
        timeoutMs: 10_000,
        signal: externalSignal,
      })
      if (state.stdout.trim() !== 'device') {
        throw new Error(`Android device ${serial} is not ready (${state.stdout.trim() || 'unknown'})`)
      }

      touchedRemote = true
      await runAdb(['-s', serial, 'shell', 'rm', '-rf', remoteDir], {
        timeoutMs: 15_000,
        signal: externalSignal,
      })
      await runAdb(['-s', serial, 'shell', 'mkdir', '-p', remoteDir], {
        timeoutMs: 15_000,
        signal: externalSignal,
      })

      const stagedItems: StagedMediaItem[] = []
      for (const file of downloaded) {
        externalSignal?.throwIfAborted()
        const remotePath = deviceMediaFilePath(safeJobId, file.fileName)
        await runAdb(['-s', serial, 'push', file.localPath, remotePath], {
          timeoutMs: 180_000,
          signal: externalSignal,
        })
        await runAdb(['-s', serial, 'shell', 'touch', remotePath], {
          timeoutMs: 15_000,
          signal: externalSignal,
        })
        const statOut = await runAdb(['-s', serial, 'shell', 'stat', '-c', '%s', remotePath], {
          timeoutMs: 15_000,
          signal: externalSignal,
        })
        const remoteBytes = Number(statOut.stdout.trim())
        if (!Number.isSafeInteger(remoteBytes) || remoteBytes !== file.bytes) {
          throw new Error(
            `Remote file size mismatch for ${file.fileName} (expected ${file.bytes}, got ${statOut.stdout.trim()})`,
          )
        }
        let legacyScanOk = false
        let legacyScanError: unknown = null
        try {
          await runAdb(
            [
              '-s',
              serial,
              'shell',
              'am',
              'broadcast',
              '-a',
              'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
              '-d',
              `file://${remotePath}`,
            ],
            { timeoutMs: 15_000, signal: externalSignal },
          )
          legacyScanOk = true
        } catch (err: unknown) {
          legacyScanError = err
        }
        // Android 11+ MediaProvider scan requires canonical `/storage/emulated/0/...` path,
        // and timestamp update ensures older MP4 metadata still sorts #1 newest in Recents/Videos.
        const canonicalPath = canonicalAndroidMediaPath(remotePath)
        let modernScanOk = false
        let modernScanError: unknown = null
        try {
          await runAdb(
            [
              '-s',
              serial,
              'shell',
              'content',
              'call',
              '--uri',
              'content://media',
              '--method',
              'scan_file',
              '--arg',
              canonicalPath,
            ],
            { timeoutMs: 20_000, signal: externalSignal },
          )
          modernScanOk = true
        } catch (err: unknown) {
          modernScanError = err
        }
        if (!legacyScanOk && !modernScanOk) {
          throw modernScanError ?? legacyScanError ?? new Error('Media scan failed')
        }
        const nowMs = Date.now()
        const nowSec = Math.floor(nowMs / 1000)
        await runAdb(
          [
            '-s',
            serial,
            'shell',
            'content',
            'update',
            '--uri',
            'content://media/external/file',
            '--where',
            `_data='${canonicalPath}'`,
            '--bind',
            `date_added:l:${nowSec}`,
            '--bind',
            `date_modified:l:${nowSec}`,
            '--bind',
            `datetaken:l:${nowMs}`,
          ],
          { timeoutMs: 15_000, signal: externalSignal },
        ).catch(() => {})

        stagedItems.push({ ...file, remotePath })
      }

      return {
        jobId: safeJobId,
        queueId: input.queueId,
        deviceSerial: serial,
        localDir,
        remoteDir,
        items: stagedItems,
        cleanup: (cleanupSignal) => cleanupJobMedia({ jobId: safeJobId, expectedSerial: serial, signal: cleanupSignal }),
      }
    } catch (error) {
      await rm(localDir, { recursive: true, force: true }).catch(() => {})
      if (touchedRemote) {
        await runAdb(['-s', serial, 'shell', 'rm', '-rf', remoteDir], { timeoutMs: 15_000 }).catch(() => {})
      }
      throw error
    }
  }

  return {
    stageJobMediaToDevice,
    cleanupJobMedia,
  }
}
