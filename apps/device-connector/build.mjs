import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const customer = process.argv.includes('--customer')
const output = customer ? 'dist-customer' : 'dist'
await mkdir(path.join(root, output), { recursive: true })
// Bundle the internal adapter/runner, not Next.js or server-side application code.
await build({ absWorkingDir: root, entryPoints: ['main.mjs'], outfile: `${output}/main.cjs`, define: { CUSTOMER_STATUS_BUILD: String(customer) }, bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron', '@mobilenext/mobile-mcp', '@modelcontextprotocol/sdk/*', 'zod'], sourcemap: false })
const mobileEntry = require.resolve('@mobilenext/mobile-mcp/lib/index.js')
const metadata = JSON.parse(await readFile(path.join(path.dirname(mobileEntry), '../package.json'), 'utf8'))
if (metadata.version !== '1.0.17') throw new Error('Mobile MCP version mismatch')
// Detect accidental entrypoint changes. This is not a signed whole-distribution manifest.
await writeFile(path.join(root, output, 'runtime-manifest.json'), JSON.stringify({ version: metadata.version, entrySha256: createHash('sha256').update(await readFile(mobileEntry)).digest('hex') }))
console.log('Bundled test connector; no installer, signing or Windows execution implied.')
