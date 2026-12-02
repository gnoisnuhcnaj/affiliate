import { createRequire } from 'node:module'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(import.meta.url)
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
  const metadata = JSON.parse(await readFile(path.join(root, 'node_modules', name, 'package.json'), 'utf8'))
  if (metadata.version !== version) throw new Error(`Pinned dependency mismatch: ${name}`)
}
const fromMcp = createRequire(require.resolve('@mobilenext/mobile-mcp/package.json'))
const fromCli = createRequire(fromMcp.resolve('mobilecli/package.json'))
const binary = path.join(path.dirname(fromCli.resolve('@mobilenext/mobilecli-windows-amd64/package.json')), 'mobilecli-windows-amd64.exe')
if (!(await stat(binary)).isFile()) throw new Error('Windows mobilecli binary missing')
console.log('Dependency pins and Windows runtime files: PASS (no device binary executed).')
if (process.argv.includes('--installer') && !(process.platform === 'win32' && process.arch === 'x64')) {
  console.error('Setup build blocked: approved compatible Windows x64 build environment unavailable. No tooling will be installed; use unpacked build only.')
  process.exitCode = 1
}
