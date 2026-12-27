import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { access, copyFile, lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'

const BRIDGE_CREDENTIAL_PATTERN = /^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/
const MAX_META_BYTES = 16 * 1024
const MAX_BUNDLE_BYTES = 5 * 1024 * 1024
const UPDATE_COOLDOWN_MS = 10 * 60_000

const remoteUpdateMetaSchema = z.strictObject({
  channel: z.literal('internal-native-control'),
  appVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  bundleSha256: z.string().regex(/^[0-9a-f]{64}$/),
  bundleBytes: z.number().int().positive().max(MAX_BUNDLE_BYTES),
  mobileMcpVersion: z.string().min(1).max(32),
  mobileMcpEntrySha256: z.string().regex(/^[0-9a-f]{64}$/),
  installerVersion: z.string().regex(/^\d+\.\d+\.\d+$/).nullable().optional(),
})

const localRuntimeManifestSchema = z.strictObject({
  version: z.string().min(1).max(32),
  entrySha256: z.string().regex(/^[0-9a-f]{64}$/),
})

const updateStateSchema = z.strictObject({
  lastAppliedSha256: z.string().regex(/^[0-9a-f]{64}$/),
  appliedAt: z.number().int().positive(),
})

export type ConnectorAutoUpdateResult =
  | { status: 'up_to_date'; bundleSha256: string }
  | { status: 'deferred_busy' }
  | { status: 'incompatible_runtime'; expectedMcpVersion: string; remoteMcpVersion: string }
  | { status: 'cooldown'; bundleSha256: string }
  | { status: 'unwritable'; reason: string }
  | { status: 'applied'; bundleSha256: string; backupPath: string }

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
    throw new Error('Canonical HTTPS origin required for connector auto-update')
  }
  return url.origin
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function readBoundedBytes(
  response: Response,
  limitBytes: number,
  signal: AbortSignal,
): Promise<Buffer> {
  if (!response.body) {
    throw new Error('Empty response body from connector update endpoint')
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
      if (total > limitBytes) {
        throw new Error('Connector update payload exceeds maximum allowed size')
      }
      chunks.push(part.value)
    }
    signal.throwIfAborted()
    return Buffer.concat(chunks)
  } finally {
    signal.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export interface ConnectorAutoUpdateOptions {
  origin: string
  credential: string
  /** Absolute path to the running `dist-native-control/main.cjs`. */
  bundlePath: string
  /** Absolute path to `dist-native-control/runtime-manifest.json`. */
  runtimeManifestPath: string
  /** Absolute path to `root/connector-update-state.json` for loop cooldown. */
  stateFilePath: string
  /** Returns true only when zero phone jobs and zero native MCP commands are active. */
  isIdle: () => Promise<boolean> | boolean
  /**
   * Called right before swapping `main.cjs` on disk: stops polling loops, waits for
   * active transports to close cleanly, and confirms `native-host.lock` does not exist.
   * Returning `false` aborts the swap safely without touching `main.cjs`.
   */
  prepareForSwap: () => Promise<boolean>
  /** Invoked after atomic swap succeeds (`app.relaunch(); app.exit(0)`). */
  relaunch: () => void | Promise<void>
  fetch?: typeof fetch
  signal?: AbortSignal
  now?: () => number
  cooldownMs?: number
}

/**
 * Checks the authenticated Affiliate server for a newer verified connector bundle,
 * validates runtime compatibility & cryptographic SHA-256, ensures the connector is
 * completely idle, atomically replaces `main.cjs` with a `.bak` rollback copy, and
 * triggers a clean relaunch.
 */
export async function checkAndApplyConnectorUpdate(
  options: ConnectorAutoUpdateOptions,
): Promise<ConnectorAutoUpdateResult> {
  const origin = validateOrigin(options.origin)
  if (!BRIDGE_CREDENTIAL_PATTERN.test(options.credential)) {
    throw new Error('Invalid bridge credential for connector auto-update')
  }
  const send = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const cooldownMs = options.cooldownMs ?? UPDATE_COOLDOWN_MS

  const localStat = await lstat(options.bundlePath)
  if (!localStat.isFile() || localStat.isSymbolicLink()) {
    return { status: 'unwritable', reason: 'Lokasi bundel connector bukan file reguler yang aman' }
  }
  const localBytes = await readFile(options.bundlePath)
  const localSha256 = sha256Hex(localBytes)

  const localManifestRaw = JSON.parse(await readFile(options.runtimeManifestPath, 'utf8')) as unknown
  const localManifest = localRuntimeManifestSchema.parse(localManifestRaw)

  const metaDeadline = AbortSignal.any([
    AbortSignal.timeout(15_000),
    ...(options.signal ? [options.signal] : []),
  ])
  // Names the running version, because the job poll that also reports it only runs with a phone attached.
  const metaResponse = await send(`${origin}/api/internal-connector-update?mode=meta&running=${localSha256}`, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: metaDeadline,
    headers: {
      Authorization: `Bearer ${options.credential}`,
    },
  })
  if (metaResponse.status === 404) {
    await metaResponse.body?.cancel().catch(() => {})
    return { status: 'up_to_date', bundleSha256: localSha256 }
  }
  if (!metaResponse.ok) {
    await metaResponse.body?.cancel().catch(() => {})
    throw new Error(`Pemeriksaan pembaruan connector gagal (HTTP ${metaResponse.status})`)
  }
  const metaBytes = await readBoundedBytes(metaResponse, MAX_META_BYTES, metaDeadline)
  const remoteMeta = remoteUpdateMetaSchema.parse(JSON.parse(metaBytes.toString('utf8')) as unknown)

  if (
    remoteMeta.mobileMcpVersion !== localManifest.version ||
    remoteMeta.mobileMcpEntrySha256 !== localManifest.entrySha256
  ) {
    return {
      status: 'incompatible_runtime',
      expectedMcpVersion: localManifest.version,
      remoteMcpVersion: remoteMeta.mobileMcpVersion,
    }
  }

  if (remoteMeta.bundleSha256 === localSha256) {
    return { status: 'up_to_date', bundleSha256: localSha256 }
  }

  // Loop-protection cooldown: if the exact target hash was just applied recently, do not relaunch again.
  try {
    const rawState = await readFile(options.stateFilePath, 'utf8')
    const state = updateStateSchema.safeParse(JSON.parse(rawState))
    if (
      state.success &&
      state.data.lastAppliedSha256 === remoteMeta.bundleSha256 &&
      now() - state.data.appliedAt < cooldownMs
    ) {
      return { status: 'cooldown', bundleSha256: remoteMeta.bundleSha256 }
    }
  } catch {
    // Missing or unreadable cooldown file is normal on first update.
  }

  if (!(await options.isIdle())) {
    return { status: 'deferred_busy' }
  }

  const bundleDir = path.dirname(options.bundlePath)
  try {
    await access(bundleDir, fsConstants.W_OK)
  } catch {
    return { status: 'unwritable', reason: 'Folder instalasi connector tidak dapat ditulis tanpa hak akses' }
  }

  const downloadDeadline = AbortSignal.any([
    AbortSignal.timeout(30_000),
    ...(options.signal ? [options.signal] : []),
  ])
  const bundleResponse = await send(`${origin}/api/internal-connector-update?mode=bundle`, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: downloadDeadline,
    headers: {
      Authorization: `Bearer ${options.credential}`,
    },
  })
  if (!bundleResponse.ok) {
    await bundleResponse.body?.cancel().catch(() => {})
    throw new Error(`Gagal mengunduh pembaruan connector (HTTP ${bundleResponse.status})`)
  }
  const downloaded = await readBoundedBytes(bundleResponse, MAX_BUNDLE_BYTES, downloadDeadline)
  if (downloaded.byteLength !== remoteMeta.bundleBytes) {
    throw new Error('Ukuran bundel pembaruan connector tidak sesuai manifest')
  }
  const actualSha256 = sha256Hex(downloaded)
  if (actualSha256 !== remoteMeta.bundleSha256) {
    throw new Error('Integritas SHA-256 bundel pembaruan connector tidak cocok')
  }
  const headerHash = bundleResponse.headers.get('x-connector-bundle-sha256')
  if (headerHash && headerHash.trim().toLowerCase() !== actualSha256) {
    throw new Error('Header integritas SHA-256 pembaruan connector tidak cocok')
  }

  const stagedPath = path.join(bundleDir, `main.cjs.next-${process.pid}-${now()}`)
  const backupPath = `${options.bundlePath}.bak`
  await writeFile(stagedPath, downloaded, { mode: 0o600 })

  try {
    if (!(await options.isIdle())) {
      await unlink(stagedPath).catch(() => {})
      return { status: 'deferred_busy' }
    }

    const safeToSwap = await options.prepareForSwap()
    if (!safeToSwap) {
      await unlink(stagedPath).catch(() => {})
      return { status: 'deferred_busy' }
    }

    // Re-verify target file identity right before replacement.
    const currentStat = await lstat(options.bundlePath)
    if (!currentStat.isFile() || currentStat.isSymbolicLink()) {
      await unlink(stagedPath).catch(() => {})
      return { status: 'unwritable', reason: 'Target bundel connector berubah sebelum diganti' }
    }

    await copyFile(options.bundlePath, backupPath)
    await rename(stagedPath, options.bundlePath)
    await writeFile(
      options.stateFilePath,
      JSON.stringify({ lastAppliedSha256: actualSha256, appliedAt: now() }),
      { mode: 0o600 },
    ).catch(() => {})

    await options.relaunch()
    return { status: 'applied', bundleSha256: actualSha256, backupPath }
  } catch (error) {
    await unlink(stagedPath).catch(() => {})
    throw error
  }
}
