import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const customer = process.argv.includes('--customer')
// Deliberate internal candidate: compile-time opt-in for native control. Never combined with
// the customer/status build, which must stay status-only.
const nativeControl = process.argv.includes('--native-control')
if (customer && nativeControl) throw new Error('--customer and --native-control are mutually exclusive')
const output = customer ? 'dist-customer' : nativeControl ? 'dist-native-control' : 'dist'
await mkdir(path.join(root, output), { recursive: true })
// Bundle the internal adapter/runner, not Next.js or server-side application code.
await build({ absWorkingDir: root, entryPoints: ['main.mjs'], outfile: `${output}/main.cjs`, define: { CUSTOMER_STATUS_BUILD: String(customer), NATIVE_CONTROL_BUILD: String(nativeControl) }, bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron', '@mobilenext/mobile-mcp', '@modelcontextprotocol/sdk/*', 'zod'], sourcemap: false })
const mobileEntry = require.resolve('@mobilenext/mobile-mcp/lib/index.js')
const metadata = JSON.parse(await readFile(path.join(path.dirname(mobileEntry), '../package.json'), 'utf8'))
if (metadata.version !== '1.0.17') throw new Error('Mobile MCP version mismatch')
// Detect accidental entrypoint changes. This is not a signed whole-distribution manifest.
await writeFile(path.join(root, output, 'runtime-manifest.json'), JSON.stringify({ version: metadata.version, entrySha256: createHash('sha256').update(await readFile(mobileEntry)).digest('hex') }))
console.log('Bundled test connector; no installer, signing or Windows execution implied.')
