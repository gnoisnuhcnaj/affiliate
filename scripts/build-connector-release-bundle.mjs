import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const connectorDir = path.join(repoRoot, 'apps', 'device-connector')
const releaseDir = path.join(repoRoot, 'connector-release', 'native-control')

// Pinned upstream Mobile MCP version & entrypoint SHA-256 verified by apps/device-connector/preflight.mjs.
const PINNED_MOBILE_MCP_VERSION = '1.0.17'
const PINNED_MOBILE_MCP_ENTRY_SHA256 =
  '72c7a22f881cf4bdecbdb54e1a421fbf531207b4fc38be684bf5173f91d81af5'

function loadEsbuild() {
  const candidates = [
    path.join(connectorDir, 'package.json'),
    path.join(repoRoot, 'package.json'),
  ]
  for (const manifestPath of candidates) {
    try {
      const req = createRequire(manifestPath)
      return req('esbuild')
    } catch {
      // Try fallback resolver.
    }
  }
  const rootReq = createRequire(path.join(repoRoot, 'package.json'))
  const tsxReq = createRequire(rootReq.resolve('tsx/package.json'))
  return tsxReq('esbuild')
}

async function resolveRuntimeManifest() {
  const connectorReq = createRequire(path.join(connectorDir, 'package.json'))
  let mobileEntry
  try {
    mobileEntry = connectorReq.resolve('@mobilenext/mobile-mcp/lib/index.js')
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'MODULE_NOT_FOUND') {
      return {
        version: PINNED_MOBILE_MCP_VERSION,
        entrySha256: PINNED_MOBILE_MCP_ENTRY_SHA256,
      }
    }
    throw err
  }
  const metadata = JSON.parse(
    await readFile(path.join(path.dirname(mobileEntry), '../package.json'), 'utf8'),
  )
  if (metadata.version !== PINNED_MOBILE_MCP_VERSION) {
    throw new Error(`Mobile MCP version mismatch: ${metadata.version}`)
  }
  const entrySha256 = createHash('sha256').update(await readFile(mobileEntry)).digest('hex')
  if (entrySha256 !== PINNED_MOBILE_MCP_ENTRY_SHA256) {
    throw new Error(`Mobile MCP entry SHA-256 mismatch: ${entrySha256}`)
  }
  return { version: metadata.version, entrySha256 }
}

async function main() {
  const esbuild = loadEsbuild()
  const pkg = JSON.parse(await readFile(path.join(connectorDir, 'package.json'), 'utf8'))
  const runtimeManifest = await resolveRuntimeManifest()

  await mkdir(releaseDir, { recursive: true })
  const outFile = path.join(releaseDir, 'main.cjs')
  await esbuild.build({
    absWorkingDir: connectorDir,
    entryPoints: ['main.mjs'],
    outfile: outFile,
    define: {
      CUSTOMER_STATUS_BUILD: 'false',
      NATIVE_CONTROL_BUILD: 'true',
    },
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron', '@mobilenext/mobile-mcp', '@modelcontextprotocol/sdk/*', 'zod'],
    sourcemap: false,
  })

  const bundleBytes = await readFile(outFile)
  const bundleSha256 = createHash('sha256').update(bundleBytes).digest('hex')
  const info = await stat(outFile)
  const manifest = {
    channel: 'internal-native-control',
    appVersion: String(pkg.version ?? '0.1.2'),
    bundleSha256,
    bundleBytes: info.size,
    mobileMcpVersion: runtimeManifest.version,
    mobileMcpEntrySha256: runtimeManifest.entrySha256,
  }
  await writeFile(
    path.join(releaseDir, 'release-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  )
  console.log(
    `Built internal connector release bundle (${info.size} bytes, sha256=${bundleSha256.slice(0, 12)}...).`,
  )
}

await main()
