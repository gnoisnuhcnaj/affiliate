import path from 'node:path'
import { createHash } from 'node:crypto'
import { lstat, mkdtemp, open, readFile, readdir, rename, rm, unlink } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// Archive SHA-256: microsoft/winget-pkgs Google.PlatformTools 37.0.3. File hashes
// were measured independently from the matching archive downloaded from Google.
const version = '37.0.3'
const archiveHash = '89d108360a3bf2924d3bea837239edaccc22fd6ff5befd3787c4348a9fe4f09d'
const hashes = {
  'adb.exe': 'bae5ce98846b19caa74a34900850caa8b21d01976932b2ad83baeb5de5651aee',
  'AdbWinApi.dll': 'ed20abfb8b423029a2278d3947c1a1235774afd1b0e0e08405591e6f1d237a49',
  'AdbWinUsbApi.dll': 'ac658211ac7991ce581f4f2efff86358abdca8eb1bc0f38d7686cbf4215f7c1f',
}
const files = [...Object.keys(hashes), 'NOTICE.txt']
const limit = 64 * 1024 * 1024
async function verify(dir) {
  const stat = await lstat(dir)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid tools directory')
  const names = await readdir(dir)
  if (names.length !== files.length || files.some(name => !names.includes(name))) throw new Error('Unexpected tools directory contents')
  for (const [name, hash] of Object.entries(hashes)) {
    const file = path.join(dir, name), s = await lstat(file)
    if (!s.isFile() || s.isSymbolicLink() || s.size > limit || createHash('sha256').update(await readFile(file)).digest('hex') !== hash) throw new Error('ADB integrity check failed')
  }
  return path.join(dir, 'adb.exe')
}
export async function cachedAdb(root) {
  const dir = path.join(root, `google-platform-tools-${version}`)
  try { await lstat(dir) } catch (e) { if (e.code === 'ENOENT') return null; throw e }
  return verify(dir)
}
export async function installAdb(root, send = fetch) {
  const existing = await cachedAdb(root)
  if (existing) return existing
  const temp = await mkdtemp(path.join(root, 'usb-setup-'))
  try {
    const response = await send(`https://dl.google.com/android/repository/platform-tools_r${version}-win.zip`, { redirect: 'error', signal: AbortSignal.timeout(180_000) })
    if (!response.ok || !response.body) throw new Error('Download unavailable')
    const zip = path.join(temp, 'tools.zip'), digest = createHash('sha256')
    const file = await open(zip, 'wx', 0o600)
    try {
      let size = 0
      for await (const chunk of response.body) {
        size += chunk.length
        if (size > limit) throw new Error('Archive too large')
        digest.update(chunk); await file.writeFile(chunk)
      }
    } finally { await file.close() }
    if (digest.digest('hex') !== archiveHash) throw new Error('Unexpected archive checksum')
    const system = process.env.SystemRoot
    if (!system || !path.win32.isAbsolute(system)) throw new Error('Windows system folder unavailable')
    await promisify(execFile)(path.join(system, 'System32', 'tar.exe'), ['-xf', zip, '-C', temp, ...files.map(n => `platform-tools/${n}`)], { windowsHide: true, timeout: 30_000 })
    const unpacked = path.join(temp, 'platform-tools')
    await verify(unpacked)
    await unlink(zip)
    const destination = path.join(root, `google-platform-tools-${version}`)
    await rename(unpacked, destination)
    return path.join(destination, 'adb.exe')
  } finally { await rm(temp, { recursive: true, force: true }) }
}
