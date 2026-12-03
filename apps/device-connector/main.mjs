import { app, Tray, Menu, dialog, nativeImage, safeStorage, shell } from 'electron'
import { createRequire } from 'node:module'
import { hostname } from 'node:os'
import path from 'node:path'
import { lstat, mkdir, readFile, open, rename } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import { MobileMcpReadOnly } from '../../connector/core/mobile-mcp.ts'
import { FileCommandStore } from '../../connector/core/command-store.ts'
import { FileDeviceJobStore } from '../../connector/core/file-store.ts'
import { PilotConnector } from '../../connector/pilot/runner.ts'
import { ConnectorFailure, connectorDiagnostic, summarizeAdbInventory } from '../../connector/core/diagnostics.ts'
import { recoverRead } from '../../connector/core/read-recovery.ts'
import { createWorkspaceInventoryReporter } from '../../connector/core/workspace-inventory-reporter.ts'
import { createInventoryCredentialStore } from '../../connector/core/inventory-credential-store.ts'
import { createWorkspaceInventoryClient, createWorkspaceLaunchClient, createWorkspaceMobileClient } from '../../connector/core/workspace-inventory.ts'
import { executeWorkspaceMobileClaim } from '../../connector/core/workspace-mobile-executor.ts'
import { prepareWorkspaceMobileCommand } from '../../connector/protocol/workspace-mobile-command.ts'
import { createTapForegroundReader, localTapAdb, withTapChromeFixture } from '../../connector/core/tap-adb-chrome-forward.ts'
import { executeWorkspaceLaunch } from '../../connector/core/workspace-launch.ts'
import { setTimeout as wait } from 'node:timers/promises'
// Replaced at bundle time, not a runtime switch a customer can override.
const customerStatus = typeof CUSTOMER_STATUS_BUILD !== 'undefined' && CUSTOMER_STATUS_BUILD
const catalogMode = !customerStatus && process.argv.includes('--workspace-catalog-test')
const launchMode = !customerStatus && process.argv.includes('--workspace-launch-test')
const internalInventoryMode = customerStatus || process.argv.includes('--internal-inventory')
const inventoryMode = internalInventoryMode || process.argv.includes('--workspace-inventory-test')
const inventoryPairingSchema = z.strictObject({
  origin: z.string().url(), bridgeId: z.string().regex(/^[A-Za-z0-9_-]{21}$/), code: z.string().regex(/^wpair_[A-Za-z0-9_-]{32}$/),
})
const exec = promisify(execFile)
const pairingSchema = z.object({ origin: z.string().url(), connectionId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), code: z.string().regex(/^pair_[A-Za-z0-9_-]{32}$/) }).strict()
const configSchema = z.object({ origin: z.string().url(), connectionId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), token: z.string().regex(/^mb1_[A-Za-z0-9_-]{43}$/) }).strict()
let tray, runner, mcp, active, timer, root, adbExecutable, sessionAbort, readyForExit = false, stopping = false, operationBusy = false, status = 'Belum berjalan'
const require = createRequire(path.join(app.getAppPath(), 'package.json'))
function validateOrigin(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('HTTPS origin tanpa path wajib')
  return url.origin
}
async function secureDirectory() {
  // Use trusted Windows utilities, fixed arguments, and the current process user SID.
  const windows = process.env.SystemRoot
  if (!windows || !path.isAbsolute(windows)) throw new Error('SystemRoot tidak valid')
  const system32 = path.join(windows, 'System32')
  const { stdout } = await exec(path.join(system32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { windowsHide: true, timeout: 5000, maxBuffer: 8192 })
  const sid = /S-1-5-(?:\d+-)*\d+/.exec(stdout)?.[0]
  if (!sid) throw new Error('Windows SID tidak terbaca')
  root = path.join(app.getPath('userData'), catalogMode ? 'private-workspace-catalog' : launchMode ? 'private-workspace-launch' : internalInventoryMode ? 'private-internal-inventory' : inventoryMode ? 'private-workspace-inventory' : 'private-pilot')
  await mkdir(root, { recursive: true })
  const stat = await lstat(root)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Private directory tidak aman')
  await exec(path.join(system32, 'icacls.exe'), [root, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F'], { windowsHide: true, timeout: 5000, maxBuffer: 8192 })
  const rootB64 = Buffer.from(root, 'utf16le').toString('base64')
  // Reject pre-existing explicit grants to other users; chmod alone is not Windows protection.
  const aclCheck = `$ErrorActionPreference='Stop'; $p=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${rootB64}')); $a=Get-Acl -LiteralPath $p; if(-not $a.AreAccessRulesProtected){throw 'Inherited ACL'}; foreach($r in $a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($r.IdentityReference.Value -ne '${sid}' -and $r.IdentityReference.Value -ne 'S-1-5-18'){throw 'Unexpected ACL'}}`
  await exec(path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(aclCheck, 'utf16le').toString('base64')], { windowsHide: true, timeout: 5000, maxBuffer: 8192 })
}
async function boundedFile(filename, limit) {
  const stat = await lstat(filename)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit) throw new Error('Berkas tidak valid')
  return readFile(filename)
}
async function importPairing() {
  if (active || runner) return
  const selected = await dialog.showOpenDialog({ title: 'Impor pairing sekali pakai', properties: ['openFile'], filters: [{ name: 'Pairing JSON', extensions: ['json'] }] })
  if (selected.canceled || selected.filePaths.length !== 1) return
  const pairing = pairingSchema.parse(JSON.parse((await boundedFile(selected.filePaths[0], 8192)).toString('utf8')))
  pairing.origin = validateOrigin(pairing.origin)
  const consent = await dialog.showMessageBox({ type: 'question', title: 'Pasangkan connector TEST?', message: `Server: ${pairing.origin}\nKoneksi: ${pairing.connectionId}\nKomputer: ${hostname()}\n\nSetelah Mulai, operator web dapat meminta screenshot HP terikat. Tutup data sensitif terlebih dahulu. Tidak ada posting atau kontrol tap/type.`, buttons: ['Batal', 'Setuju pairing'], defaultId: 0, cancelId: 0, noLink: true })
  if (consent.response !== 1) return
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Enkripsi DPAPI tidak tersedia; pairing ditolak')
  const response = await fetch(`${pairing.origin}/api/mobile-bridge/${encodeURIComponent(pairing.connectionId)}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'pair', code: pairing.code, hostName: hostname().slice(0,100) }) })
  // Pairing response is small; enforce streamed bytes, including chunked responses.
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Respons pairing kosong')
  const chunks = []; let size = 0
  try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 8192) throw new Error('Respons pairing terlalu besar'); chunks.push(part.value) } } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  if (!response.ok) throw new Error('Pairing ditolak; jangan ulangi otomatis')
  const result = z.object({ token: z.string().regex(/^mb1_[A-Za-z0-9_-]{43}$/), connectionId: z.literal(pairing.connectionId), generation: z.number().int().nonnegative() }).strict().parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  const encrypted = safeStorage.encryptString(JSON.stringify({ origin: pairing.origin, connectionId: pairing.connectionId, token: result.token }))
  const temporary = path.join(root, `credential-${randomBytes(8).toString('hex')}.tmp`)
  const file = await open(temporary, 'wx', 0o600)
  try { await file.writeFile(encrypted); await file.sync() } finally { await file.close() }
  await rename(temporary, path.join(root, 'credential.dpapi'))
  status = 'Pairing tersimpan; belum berjalan'; updateTray()
}
import { cachedAdb, installAdb } from './managed-adb.mjs'
const platformToolsTerms = 'https://developer.android.com/studio/terms'
async function selectAdb() {
  if (runner || active || stopping) return
  let candidate
  if (customerStatus) {
    try {
      const ready = await cachedAdb(root)
      if (ready) { adbExecutable = ready; status = 'USB siap'; updateTray(); return }
    } catch {
      await dialog.showMessageBox({ type: 'error', message: 'File USB connector tidak lolos pemeriksaan. Hubungi pengelola untuk memperbaiki instalasi.' }); return
    }
    const sdk = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe')
    if (sdk && await lstat(sdk).then(s => s.isFile() && !s.isSymbolicLink(), () => false)) candidate = sdk
    else {
      for (;;) {
        const choice = await dialog.showMessageBox({ type: 'info', title: 'Siapkan USB sekali saja', message: 'Connector dapat mengunduh Android Platform-Tools langsung dari Google. Dengan memilih Setuju dan unduh, Anda menerima ketentuan Android SDK. Tidak perlu administrator atau mengubah PATH.', buttons: ['Setuju dan unduh', 'Baca ketentuan Google', 'Gunakan folder sendiri', 'Batal'], defaultId: 3, cancelId: 3 })
        if (choice.response === 3) return
        if (choice.response === 1) { await shell.openExternal(platformToolsTerms); continue }
        if (choice.response === 2) break
        if (choice.response !== 0) return
        status = 'Menyiapkan USB · mengunduh dari Google'; updateTray()
        try { adbExecutable = await installAdb(root); status = 'USB siap'; updateTray() }
        catch { status = 'USB belum siap'; updateTray(); await dialog.showMessageBox({ type: 'error', message: 'ADB belum dipasang. Periksa internet dan ruang disk, lalu coba lagi. Jika tetap gagal, pilih Gunakan folder sendiri dengan Platform-Tools resmi.' }) }
        return
      }
      const folder = await dialog.showOpenDialog({ title: 'Pilih folder platform-tools hasil ekstraksi', properties: ['openDirectory'] })
      if (folder.canceled || folder.filePaths.length !== 1) return
      candidate = path.join(folder.filePaths[0], 'adb.exe')
    }
  } else {
    const selected = await dialog.showOpenDialog({ title: 'Pilih adb.exe dari Platform-Tools resmi', properties: ['openFile'], filters: [{ name: 'Android Debug Bridge', extensions: ['exe'] }] })
    if (selected.canceled || selected.filePaths.length !== 1) return
    candidate = selected.filePaths[0]
  }
  if (!path.isAbsolute(candidate) || candidate.startsWith('\\\\') || candidate.includes(';') || path.basename(candidate).toLowerCase() !== 'adb.exe') throw new Error('Pilih adb.exe lokal yang dipercaya')
  const bytes = await boundedFile(candidate, 64 * 1024 * 1024)
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('ADB bukan executable Windows')
  // Check companion files without executing an arbitrary executable during selection.
  for (const name of ['AdbWinApi.dll', 'AdbWinUsbApi.dll']) await boundedFile(path.join(path.dirname(candidate), name), 64 * 1024 * 1024)
  const consent = await dialog.showMessageBox({ type: 'warning', title: 'Gunakan ADB lokal ini?', message: `${candidate}\n\nPilih hanya Platform-Tools dari sumber resmi Google. Pemeriksaan nama/header bukan bukti keaslian executable. Folder ini ditambahkan hanya ke PATH proses MCP, bukan PATH Windows.`, buttons: ['Batal', 'Gunakan ADB ini'], defaultId: 0, cancelId: 0 })
  if (consent.response !== 1) return
  adbExecutable = candidate
  status = 'ADB dipilih untuk sesi ini; belum berjalan'; updateTray()
}
async function start() {
  if (active || runner || stopping) return
  if (!adbExecutable) { await dialog.showMessageBox({ type: 'info', message: 'Pilih adb.exe dari menu tray terlebih dahulu. Tidak perlu mengubah PATH Windows.' }); return }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('DPAPI tidak tersedia')
  const config = configSchema.parse(JSON.parse(safeStorage.decryptString(await boundedFile(path.join(root, 'credential.dpapi'), 16384))))
  config.origin = validateOrigin(config.origin)
  const consent = await dialog.showMessageBox({ type: 'warning', title: 'Mulai kontrol Mobile MCP TEST?', message: `Server: ${config.origin}\nOperator website dapat membuka sesi kontrol HP: tap, ketik, buka/tutup aplikasi dan baca layar. Aksi pada aplikasi aktif dapat mengubah atau mengirim data. Artifact, batch, recording dan cloud belum siap dalam build ini. Tutup OTP/password/chat. ADB dan USB debugging harus sudah disiapkan manual.`, buttons: ['Batal', 'Mulai'], defaultId: 0, cancelId: 0 })
  if (consent.response !== 1) return
  await connectMobileMcp()
  runner = new PilotConnector({ ...config, store: new FileDeviceJobStore(path.join(root, 'receipts')), commandStore: new FileCommandStore(path.join(root, 'command-receipts')), mcp })
  status = 'Aktif · kontrol Mobile MCP'; updateTray(); void tick()
}
async function mobileMcpOptions() {
  const script = require.resolve('@mobilenext/mobile-mcp/lib/index.js')
  const manifest = JSON.parse(await readFile(path.join(app.getAppPath(), customerStatus ? 'dist-customer' : 'dist', 'runtime-manifest.json'), 'utf8'))
  if (createHash('sha256').update(await readFile(script)).digest('hex') !== manifest.entrySha256 || manifest.version !== '1.0.17') throw new Error('Runtime MCP berubah; start ditolak')
  const runtimeRequire = createRequire(require.resolve('@mobilenext/mobile-mcp/package.json'))
  const cliRequire = createRequire(runtimeRequire.resolve('mobilecli/package.json'))
  const mobileCliExecutable = path.join(path.dirname(cliRequire.resolve('@mobilenext/mobilecli-windows-amd64/package.json')), 'mobilecli-windows-amd64.exe')
  await boundedFile(mobileCliExecutable, 100 * 1024 * 1024)
  return { nodeExecutable: process.execPath, serverScript: script, cwd: root, electronRunAsNode: true, mobileCliExecutable, adbExecutable }
}
async function connectMobileMcp() {
  const options = await mobileMcpOptions()
  sessionAbort = new AbortController()
  const signal = sessionAbort.signal
  updateTray()
  await recoverRead(async () => {
    const candidate = new MobileMcpReadOnly(options)
    mcp = candidate
    try { await candidate.connect(); signal.throwIfAborted() }
    catch { await candidate.close(); signal.throwIfAborted(); throw new ConnectorFailure('initialize') }
  }, signal)
}
const loginOptions = () => ({ name: 'AffiliateInventoryStatus', path: process.execPath, args: ['--internal-inventory', '--resume-status'] })
const autoAvailable = () => internalInventoryMode && !launchMode && !catalogMode && app.isPackaged
function autoEnabled() {
  if (!autoAvailable()) return false
  const options = loginOptions()
  // Electron 39 parses the lookup path as a command line; quote names with spaces.
  // launchItems.args uses Chromium GetArgs(), which omits --switches. It cannot
  // prove startup flags. Entry approval is not authority: automatic resume also
  // requires --resume-status, internal mode and encrypted device-bound consent.
  return app.getLoginItemSettings({ ...options, path: `"${options.path}"` }).launchItems.some(item => item.enabled && item.scope === 'user' && item.name === options.name && item.path.toLowerCase() === options.path.toLowerCase())
}
async function adbFingerprint(executable) {
  const hash = createHash('sha256')
  for (const file of [executable, ...['AdbWinApi.dll', 'AdbWinUsbApi.dll'].map(name => path.join(path.dirname(executable), name))]) {
    hash.update(createHash('sha256').update(await boundedFile(file, 64 * 1024 * 1024)).digest())
  }
  return hash.digest('hex')
}
async function changeAutoResume(enabled) {
  if (!autoAvailable()) return
  const store = createInventoryCredentialStore(root, safeStorage)
  const saved = await store.load()
  if (!saved && enabled) throw new Error('Pasangkan perangkat terlebih dahulu')
  if (saved) await store.save({ ...saved, autoResumeAdbHash: enabled ? await adbFingerprint(saved.adbExecutable) : undefined })
  app.setLoginItemSettings({ ...loginOptions(), path: `"${process.execPath}"`, openAtLogin: enabled })
  updateTray()
}
async function beginInventory(client, token, selectedSerial) {
  const candidate = createWorkspaceInventoryReporter({ selectedSerial, token, client, mcp })
  const signal = sessionAbort.signal
  const report = await candidate.runOnce(signal)
  signal.throwIfAborted()
  runner = candidate
  status = report.status; updateTray()
  timer = setTimeout(() => { void tick() }, report.delay)
}
async function diagnoseAutoResume() {
  if (!internalInventoryMode) return
  let message = `Versi aplikasi: ${app.getVersion()}\nArgumen startup: ${process.argv.includes('--resume-status') ? 'ada' : 'tidak ada'}\n`
  try {
    message += `Startup Windows cocok dan diizinkan: ${autoEnabled() ? 'ya' : 'tidak'}\n`
    const saved = await createInventoryCredentialStore(root, safeStorage).load()
    message += `Koneksi tersimpan: ${saved ? 'ada' : 'tidak ada'}\nPersetujuan otomatis tersimpan: ${saved?.autoResumeAdbHash ? 'ada' : 'tidak ada'}\n`
    if (saved?.autoResumeAdbHash) message += `Integritas ADB: ${await adbFingerprint(saved.adbExecutable) === saved.autoResumeAdbHash ? 'cocok' : 'berubah'}\n`
  } catch { message += 'Pemeriksaan penyimpanan atau ADB belum berhasil.\n' }
  await dialog.showMessageBox({ type: 'info', title: 'Diagnosis sambungan otomatis', message, buttons: ['Tutup'] })
}
async function resumeInventory(automatic = false) {
  if (!internalInventoryMode || active || runner || stopping) return
  if (automatic && !autoEnabled()) { status = 'Otomatis ditahan · pengaturan startup belum cocok'; updateTray(); return }
  const saved = await createInventoryCredentialStore(root, safeStorage).load()
  if (automatic && !saved?.autoResumeAdbHash) { status = 'Otomatis ditahan · persetujuan tersimpan belum ada'; updateTray(); return }
  if (automatic && await adbFingerprint(saved.adbExecutable) !== saved.autoResumeAdbHash) throw new Error('ADB berubah; periksa Platform-Tools sebelum mengaktifkan kembali sambungan otomatis.')
  if (!saved) { await dialog.showMessageBox({ type: 'info', message: 'Belum ada koneksi tersimpan. Hubungkan status perangkat terlebih dahulu.' }); return }
  if (!automatic) {
    const consent = await dialog.showMessageBox({ type: 'question', title: 'Lanjutkan koneksi status perangkat?', message: `Server: ${saved.origin}\nPerangkat: ${saved.selectedSerial}\nADB: ${saved.adbExecutable}\n\nHanya identitas dan status perangkat yang dilaporkan. Tidak membaca layar atau menjalankan aksi HP.`, buttons: ['Batal', 'Lanjutkan'], defaultId: 0, cancelId: 0, noLink: true })
    if (consent.response !== 1) return
  }
  // Do not execute a changed/missing ADB path from the encrypted record without inspection.
  const bytes = await boundedFile(saved.adbExecutable, 64 * 1024 * 1024)
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('ADB tersimpan tidak valid')
  for (const name of ['AdbWinApi.dll', 'AdbWinUsbApi.dll']) await boundedFile(path.join(path.dirname(saved.adbExecutable), name), 64 * 1024 * 1024)
  adbExecutable = saved.adbExecutable
  const client = createWorkspaceInventoryClient(validateOrigin(saved.origin), saved.bridgeId, fetch, 'internal')
  let reporting = false
  try {
    await connectMobileMcp()
    await beginInventory(client, saved.token, saved.selectedSerial)
    reporting = true
  } finally { if (!reporting) await stop() }
}
async function customerConnect() {
  if (!customerStatus || runner || active || stopping) return
  const ready = await dialog.showMessageBox({ type: 'info', title: 'Hubungkan HP ke Affiliate', message: '1. Di website: Account → Koneksi perangkat → Buat pairing Windows, lalu unduh berkas pairing.\n2. Colok satu HP Android dengan kabel data. Aktifkan USB debugging dan izinkan PC ini pada HP.\n3. Klik Lanjutkan untuk memeriksa USB dan memilih berkas pairing.', buttons: ['Lanjutkan', 'Nanti'], defaultId: 0, cancelId: 1 })
  if (ready.response !== 0) return
  if (!adbExecutable) await selectAdb()
  if (adbExecutable) await reportInventory()
}
async function reportInventory() {
  if (active || runner || stopping) return
  if (internalInventoryMode && !safeStorage.isEncryptionAvailable()) throw new Error('Enkripsi DPAPI tidak tersedia; pairing ditolak')
  if (!adbExecutable) { await dialog.showMessageBox({ type: 'info', message: 'Pilih adb.exe terlebih dahulu.' }); return }
  const selected = await dialog.showOpenDialog({ title: internalInventoryMode ? 'Buka pairing perangkat internal' : 'Buka pairing inventory staging', properties: ['openFile'], filters: [{ name: 'Pairing JSON', extensions: ['json'] }] })
  if (selected.canceled || selected.filePaths.length !== 1) return
  const pairing = inventoryPairingSchema.parse(JSON.parse((await boundedFile(selected.filePaths[0], 8192)).toString('utf8')))
  if (customerStatus && pairing.origin !== 'https://affiliate.livougroup.com') throw new Error('Gunakan berkas pairing dari website Affiliate.')
  const client = createWorkspaceInventoryClient(validateOrigin(pairing.origin), pairing.bridgeId, fetch, internalInventoryMode ? 'internal' : 'staging')
  let reporting = false
  try {
    await connectMobileMcp()
    const signal = sessionAbort.signal
    const inventory = await mcp.listDevices(async () => signal.throwIfAborted(), signal)
    const online = inventory.filter(device => device.state === 'online')
    if (online.length !== 1) throw new Error('Hubungkan tepat satu Android fisik yang telah diotorisasi.')
    const device = online[0]
    const consent = await dialog.showMessageBox({ type: 'question', title: 'Kirim inventory Android?', message: `Perangkat: ${device.name}\nServer: ${pairing.origin}\n\nHanya kirim identitas dan status perangkat. Tidak membaca layar atau menjalankan perintah pada HP.${internalInventoryMode ? '\n\nKoneksi tersimpan hanya untuk HP ini. Pengaturan mulai otomatis dapat diubah dari tray.' : ''}`, ...(autoAvailable() && { checkboxLabel: 'Sambungkan otomatis saat saya masuk Windows', checkboxChecked: false }), buttons: ['Batal', 'Kirim'], defaultId: 0, cancelId: 0, noLink: true })
    if (consent.response !== 1) return
    signal.throwIfAborted()
    const fresh = await mcp.listDevices(async () => signal.throwIfAborted(), signal)
    const present = fresh.filter(item => item.state === 'online')
    if (present.length !== 1 || present[0].id !== device.id) throw new Error('Perangkat berubah; inventory tidak dikirim.')
    signal.throwIfAborted()
    // Internal resume is isolated from the pilot credential; staging stays ephemeral.
    const { token } = await client.pair(pairing.code)
    if (internalInventoryMode) await createInventoryCredentialStore(root, safeStorage).save({ version: 1, origin: validateOrigin(pairing.origin), bridgeId: pairing.bridgeId, token, selectedSerial: device.id, adbExecutable })
    signal.throwIfAborted()
    if (autoAvailable()) await changeAutoResume(consent.checkboxChecked === true)
    signal.throwIfAborted()
    await beginInventory(client, token, device.id)
    reporting = true
  } finally { if (!reporting) await stop() }
}
async function startWorkspaceLaunch() {
  if (!adbExecutable) { await dialog.showMessageBox({ type: 'info', message: 'Pilih adb.exe terlebih dahulu.' }); return }
  const selected = await dialog.showOpenDialog({ title: 'Buka pairing launch staging', properties: ['openFile'], filters: [{ name: 'Pairing JSON', extensions: ['json'] }] })
  if (selected.canceled || selected.filePaths.length !== 1) return
  const pairing = inventoryPairingSchema.parse(JSON.parse((await boundedFile(selected.filePaths[0], 8192)).toString('utf8')))
  const client = createWorkspaceLaunchClient(validateOrigin(pairing.origin), pairing.bridgeId)
  try {
    await connectMobileMcp()
    const signal = AbortSignal.any([sessionAbort.signal, AbortSignal.timeout(300_000)])
    const adapter = mcp
    const readInventory = () => adapter.listDevices(async () => signal.throwIfAborted(), signal)
    const onlyOnline = (devices) => devices.filter(device => device.state === 'online')
    const devices = onlyOnline(await readInventory())
    if (devices.length !== 1) throw new Error('Hubungkan tepat satu Android fisik.')
    const device = devices[0]
    const consent = await dialog.showMessageBox({ type: 'warning', title: 'Tes buka TikTok satu kali?', message: `Perangkat: ${device.name}\nServer: ${pairing.origin}\n\nStaging boleh membuka TikTok satu kali dan memeriksa aplikasi aktif. Tidak ada screenshot, ketik, atau posting.`, buttons: ['Batal', 'Mulai tes'], defaultId: 0, cancelId: 0, noLink: true })
    if (consent.response !== 1) return
    signal.throwIfAborted()
    const { token } = await client.pair(pairing.code)
    const store = new FileCommandStore(path.join(root, 'command-receipts'))
    // Use the same device lock as the pilot; never clear an uncertain pilot receipt.
    const deviceStore = new FileDeviceJobStore(path.join(app.getPath('userData'), 'private-pilot', 'receipts'))
    status = 'Staging · menunggu satu perintah'; updateTray()
    while (!signal.aborted) {
      const fresh = await readInventory()
      const present = onlyOnline(fresh)
      if (present.length !== 1 || present[0].id !== device.id) throw new Error('Perangkat berubah; sesi dihentikan.')
      await client.heartbeat(token, device.id, fresh)
      signal.throwIfAborted()
      const claim = await client.poll(token, device.id)
      if (claim) {
        await executeWorkspaceLaunch(claim, {
          store, deviceStore, mcp: adapter, selectedSerial: device.id, signal,
          check: proof => client.check(token, proof),
          authorizeDispatch: proof => client.authorizeDispatch(token, proof),
          acknowledge: async (proof, outcome) => {
            await client.complete(token, proof, outcome)
            status = outcome === 'foreground_verified' ? 'TikTok terverifikasi di depan' : 'Aplikasi aktif belum terverifikasi'
          },
        })
        return
      }
      await wait(5000, undefined, { signal })
    }
  } finally { await stop() }
}
async function startWorkspaceCatalog() {
  if (!adbExecutable) { await dialog.showMessageBox({ type: 'info', message: 'Pilih adb.exe terlebih dahulu.' }); return }
  const selected = await dialog.showOpenDialog({ title: 'Buka manifest tes katalog staging', properties: ['openFile'], filters: [{ name: 'Manifest JSON', extensions: ['json'] }] })
  if (selected.canceled || selected.filePaths.length !== 1) return
  let stage = 'enrollment'
  let readback
  try {
    const enrollment = inventoryPairingSchema.extend({ fixtureUrl: z.string().max(200) })
      .parse(JSON.parse((await boundedFile(selected.filePaths[0], 8192)).toString('utf8')))
    const client = createWorkspaceMobileClient(validateOrigin(enrollment.origin), enrollment.bridgeId)
    stage = 'initialize'
    await connectMobileMcp()
    stage = 'inventory'
    const signal = AbortSignal.any([sessionAbort.signal, AbortSignal.timeout(300_000)])
    const adapter = mcp
    const inventory = async () => (await adapter.listDevices(async () => signal.throwIfAborted(), signal)).filter(device => device.state === 'online')
    const devices = await inventory()
    if (devices.length !== 1) throw new Error('Hubungkan tepat satu Android fisik.')
    const device = devices[0]
    const consent = await dialog.showMessageBox({ type: 'warning', title: 'Hubungkan perangkat tes?', message: `Perangkat: ${device.name}\nServer: ${enrollment.origin}\nHalaman: ${enrollment.fixtureUrl}\n\nTahap ini hanya melaporkan perangkat, belum menjalankan perintah.`, buttons: ['Batal', 'Hubungkan'], defaultId: 0, cancelId: 0, noLink: true })
    if (consent.response !== 1) return
    signal.throwIfAborted()
    stage = 'screen'
    readback = new MobileMcpReadOnly(await mobileMcpOptions())
    await readback.connect()
    return await withTapChromeFixture({ adb: localTapAdb(adbExecutable), selectedSerial: device.id, expectedUrl: enrollment.fixtureUrl, foregroundPackage: createTapForegroundReader(readback, device.id), signal }, async verifyFixture => {
      await verifyFixture(device.id, signal)
      stage = 'pairing'
      const { token, generation } = await client.pair(enrollment.code)
      stage = 'heartbeat'
      async function reportDevice() {
        signal.throwIfAborted()
        const fresh = await inventory()
        if (fresh.length !== 1 || fresh[0].id !== device.id) throw new Error('Perangkat berubah; sesi dihentikan.')
        await client.heartbeat(token, device.id, fresh)
      }
      await reportDevice()
      const refresh = new AbortController()
      let refreshError
      const heartbeat = (async () => {
        const pending = AbortSignal.any([refresh.signal, signal])
        while (!pending.aborted) {
          await wait(10_000, undefined, { signal: pending })
          await reportDevice()
        }
      })().catch(error => { if (!refresh.signal.aborted || error.name !== 'AbortError') refreshError = error })
      stage = 'manifest'
      let manifest
      try {
        const selected = await dialog.showOpenDialog({ title: 'Setujui perangkat di website, lalu buka manifest perintah', properties: ['openFile'], filters: [{ name: 'Manifest JSON', extensions: ['json'] }] })
        if (selected.canceled || selected.filePaths.length !== 1) return
        manifest = z.strictObject({
          bridgeId: inventoryPairingSchema.shape.bridgeId,
          bridgeGeneration: z.number().int().positive(),
          deviceId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
          commands: z.array(z.unknown()).min(1).max(100),
        }).parse(JSON.parse((await boundedFile(selected.filePaths[0], 131072)).toString('utf8')))
      } finally { refresh.abort(); await heartbeat }
      if (refreshError) throw refreshError
      signal.throwIfAborted()
      const commands = manifest.commands.map(prepareWorkspaceMobileCommand)
      const fixtureTools = new Set(['mobile_get_foreground_app', 'mobile_get_screen_size', 'mobile_get_orientation', 'mobile_list_elements_on_screen', 'mobile_click_on_screen_at_coordinates', 'mobile_swipe_on_screen', 'mobile_type_keys', 'mobile_take_screenshot'])
      if (manifest.bridgeId !== enrollment.bridgeId || manifest.bridgeGeneration !== generation ||
          commands.some(command => command.deviceId !== manifest.deviceId || !fixtureTools.has(command.tool)) ||
          new Set(commands.map(command => command.operationId)).size !== commands.length) throw new Error('Manifest fixture tidak valid')
      const approval = await dialog.showMessageBox({ type: 'warning', title: 'Jalankan rangkaian tes fixture?', message: `Perangkat: ${device.name}\nHalaman: ${enrollment.fixtureUrl}\n\nUrutan tool: ${commands.map(command => command.tool).join(', ')}\n\nJangan gunakan HP selama tes. Hasil hanya untuk staging.`, buttons: ['Batal', 'Mulai tes'], defaultId: 0, cancelId: 0, noLink: true })
      if (approval.response !== 1) return
      await verifyFixture(device.id, signal)
      const store = new FileCommandStore(path.join(root, 'command-receipts'))
      const deviceStore = new FileDeviceJobStore(path.join(app.getPath('userData'), 'private-pilot', 'receipts'))
      for (const approved of commands) {
        stage = 'claim'
        let claim = null
        while (!claim) {
          signal.throwIfAborted()
          const fresh = await inventory()
          if (fresh.length !== 1 || fresh[0].id !== device.id) throw new Error('Perangkat berubah; sesi dihentikan.')
          await client.heartbeat(token, device.id, fresh)
          claim = await client.poll(token, device.id)
          if (!claim) await wait(5000, undefined, { signal })
        }
        const actual = prepareWorkspaceMobileCommand(claim.command)
        if (actual.operationId !== approved.operationId || actual.digest !== approved.digest) throw new Error('Perintah berbeda dari manifest lokal')
        stage = 'checkpoint'
        let failed = false
        await executeWorkspaceMobileClaim(claim, {
          store, deviceStore, selectedSerial: device.id, selectedDeviceId: manifest.deviceId, signal,
          mcp: { invokeTool: async (name, args, scope, actionSignal) => {
            const combined = actionSignal ? AbortSignal.any([signal, actionSignal]) : signal
            await verifyFixture(device.id, combined)
            return adapter.invokeTool(name, args, { ...scope, authorizeDispatch: async () => {
              await scope.authorizeDispatch()
              await verifyFixture(device.id, combined)
            } }, combined)
          } },
          check: proof => client.check(token, proof),
          authorizeDispatch: proof => client.authorizeDispatch(token, proof),
          acknowledge: async (proof, result) => { await client.complete(token, proof, result); failed = !!result.isError },
        })
        if (failed) { status = 'Tes katalog berhenti: tool gagal'; return }
      }
      status = 'Perintah terkirim · periksa hasil acceptance di staging'
    })
  } catch (error) {
    if (error instanceof ConnectorFailure) throw error
    throw new ConnectorFailure(stage, stage === 'enrollment' || stage === 'manifest' ? 'invalid_response' : 'unavailable')
  } finally {
    // Cleanup must never replace the real, stage-attributed failure.
    await readback?.close().catch(() => {})
    await stop().catch(() => {})
  }
}
async function tick() {
  if (!runner || stopping) return
  active = runner.runOnce()
  let delay = 10000
  try {
    const report = await active
    if (inventoryMode && !catalogMode && !launchMode && !stopping && runner) { delay = report.delay; status = report.status; updateTray() }
  } catch (error) {
    if (!stopping) { status = connectorDiagnostic(error).message; await stop(false) }
    return
  } finally { active = undefined }
  if (runner && !stopping) timer = setTimeout(() => { void tick() }, delay)
}
async function stop(waitForActive = true) {
  stopping = true; sessionAbort?.abort(); clearTimeout(timer); runner?.stop(); runner = undefined
  await mcp?.close(); mcp = undefined
  if (waitForActive) await active?.catch(() => {})
  // The runner preserves device locks after uncertain reads/results. Never delete them here.
  stopping = false; updateTray()
}
function guarded(fn) { return () => {
  if (operationBusy) return
  operationBusy = true; updateTray()
  void fn().catch(async error => { await stop(); status = connectorDiagnostic(error).message; await dialog.showMessageBox({ type:'error', message:status }) }).finally(() => { operationBusy = false; updateTray() })
} }
async function diagnoseAdb() {
  if (!adbExecutable) { await dialog.showMessageBox({ type: 'info', message: 'Pilih adb.exe terlebih dahulu.' }); return }
  let message
  try {
    const { stdout } = await exec(adbExecutable, ['devices', '-l'], { shell: false, windowsHide: true, timeout: 8000, maxBuffer: 65536 })
    const counts = summarizeAdbInventory(stdout)
    message = `ADB: ${counts.online} device siap, ${counts.unauthorized} menunggu izin USB, ${counts.offline} offline.\nDaftar kosong bukan bukti HP siap. Jika ADB siap tetapi inventory web kosong, hentikan lalu periksa sesi MCP; jangan ulangi job yang belum pasti.`
  } catch { message = 'Diagnosis ADB gagal. Periksa executable dan kabel; output mentah tidak ditampilkan.' }
  await dialog.showMessageBox({ type: 'info', title: 'Diagnosis USB (tanpa membaca layar)', message })
}
function updateTray() {
  if (!tray) return
  const enabled = !runner && !stopping && !operationBusy
  const modeActions = catalogMode
    ? [{ label: 'Mulai tes katalog staging', enabled, click: guarded(startWorkspaceCatalog) }]
    : launchMode
      ? [{ label: 'Mulai tes buka TikTok', enabled, click: guarded(startWorkspaceLaunch) }]
      : inventoryMode
        ? [{ label: internalInventoryMode ? 'Hubungkan status perangkat' : 'Hubungkan status perangkat staging', enabled, click: guarded(customerStatus ? customerConnect : reportInventory) }, ...(internalInventoryMode ? [{ label: 'Lanjutkan koneksi tersimpan', enabled, click: guarded(resumeInventory) }] : [])]
        : [{ label: 'Impor pairing', enabled, click: guarded(importPairing) }, { label: 'Mulai kontrol Mobile MCP', enabled, click: guarded(start) }]
  if (internalInventoryMode) modeActions.push({ label: 'Diagnosis sambungan otomatis', enabled: !operationBusy && !stopping, click: guarded(diagnoseAutoResume) })
  if (autoAvailable()) modeActions.push({ type: 'checkbox', label: 'Sambungkan otomatis saat masuk Windows', checked: autoEnabled(), enabled: !operationBusy && !stopping, click: item => guarded(() => changeAutoResume(item.checked))() })
  tray.setToolTip(`Device Connector ${catalogMode ? 'CATALOG TEST' : launchMode ? 'LAUNCH TEST' : internalInventoryMode ? 'Status perangkat' : inventoryMode ? 'INVENTORY TEST' : 'TEST'} · ${status}`)
  tray.setContextMenu(Menu.buildFromTemplate([{ label: status, enabled: false }, { label: 'Pilih adb.exe', enabled, click: guarded(selectAdb) }, { label: 'Diagnosis USB', enabled, click: guarded(diagnoseAdb) }, ...modeActions, { label: 'Hentikan', enabled: !stopping && (!!runner || !!sessionAbort && !sessionAbort.signal.aborted), click: () => { void stop().then(() => { status = 'Dihentikan'; updateTray() }) } }, { type:'separator' }, { label:'Keluar', click: () => app.quit() }]))
}
app.on('window-all-closed', () => {})
app.on('before-quit', event => { if (!readyForExit) { event.preventDefault(); void stop().finally(() => { readyForExit = true; app.quit() }) } })
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(async () => {
  if (process.platform !== 'win32') throw new Error('Pilot ini hanya untuk Windows')
  await secureDirectory()
  const pixels = Buffer.alloc(16 * 16 * 4)
  for (let y = 2; y < 14; y++) for (let x = 4; x < 12; x++) {
    if (x === 4 || x === 11 || y === 2 || y === 13) pixels.set([90, 90, 90, 255], (y * 16 + x) * 4)
  }
  const icon = nativeImage.createFromBitmap(pixels, { width: 16, height: 16, scaleFactor: 1 })
  tray = new Tray(icon); updateTray()
  if (autoAvailable() && process.argv.includes('--resume-status')) guarded(() => resumeInventory(true))()
  else if (customerStatus) guarded(async () => {
    if (await createInventoryCredentialStore(root, safeStorage).load()) await resumeInventory()
    else await customerConnect()
  })()
}).catch(async () => { await dialog.showMessageBox({type:'error',message:'Connector TEST tidak dapat memverifikasi penyimpanan Windows yang aman. Tidak dijalankan.'}); app.quit() })
