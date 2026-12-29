import { app, Tray, Menu, dialog, nativeImage, powerSaveBlocker, safeStorage, shell } from 'electron'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import { MobileMcpReadOnly } from '../../connector/core/mobile-mcp.ts'
import { NativeMobileMcp } from '../../connector/core/mobile-mcp-native.ts'
import { NativeLinkError, createNativeControlClient } from '../../connector/core/native-connector-client.ts'
import { createNativeControlAuthorizer, createNativeControlRunner, createNativeHostLock, isNativeHostLocked } from '../../connector/core/native-control-host.ts'
import { FileCommandStore } from '../../connector/core/command-store.ts'
import { ConnectorFailure, connectorDiagnostic, listOnlinePhysicalAdbSerials, summarizeAdbInventory } from '../../connector/core/diagnostics.ts'
import { recoverRead } from '../../connector/core/read-recovery.ts'
import { createWorkspaceInventoryReporter } from '../../connector/core/workspace-inventory-reporter.ts'
import { createInventoryCredentialStore } from '../../connector/core/inventory-credential-store.ts'
import { createWorkspaceInventoryClient } from '../../connector/core/workspace-inventory.ts'
import { createAdbCommandRunner, createMobileMediaStager, sweepStaleLocalStaging } from '../../connector/core/mobile-media-transfer.ts'
import { probeAndroidDeviceTelemetry, readAndroidClipboardText, sweepOrphanRemoteUploadDirs, wakeAndPrepareAndroidDevice } from '../../connector/core/mobile-device-health.ts'
import { captureAdbFailureScreenshot, confirmAppLaunches, createDefaultDeviceAccountChecker, createDefaultMobileMcpUploadDriver, createDefaultMobileMetricsReader, createSerializedMobileToolTransport, createSharedNativeMcp } from '../../connector/core/mobile-platform-uploader.ts'
import { createMobileFlowRunner, createUploadFlowPreparer } from '../../connector/core/mobile-flow-engine.ts'
import { createMobileUploadJobsClient, createMultiDeviceUploadScheduler } from '../../connector/core/mobile-upload-scheduler.ts'
import { checkAndApplyConnectorUpdate } from '../../connector/core/connector-auto-updater.ts'
import { createConnectorLink, waitForApproval } from '../../connector/core/connector-link.ts'
import { drawTrayIcon, TRAY_ICON_SIZE } from '../../connector/core/tray-icon.ts'
import { addWaitingPhones, parseUsbPhones } from '../../connector/core/usb-phones.ts'
import { cachedAdb, installAdb } from './managed-adb.mjs'

// Replaced at bundle time, not a runtime switch a customer can override.
const customerStatus = typeof CUSTOMER_STATUS_BUILD !== 'undefined' && CUSTOMER_STATUS_BUILD
// Compile-time marker so each bundle reads its own runtime-manifest.json.
const nativeControlBuild = typeof NATIVE_CONTROL_BUILD !== 'undefined' && NATIVE_CONTROL_BUILD
const stagingInventoryMode = !customerStatus && process.argv.includes('--workspace-inventory-test')
const internalInventoryMode = customerStatus || !stagingInventoryMode
// Native control is never enabled in the customer/status build or staging inventory mode.
const nativeControlMode = !customerStatus && !stagingInventoryMode
// The website this build belongs to; fixed at bundle time, like the build profile.
const websiteOrigin = typeof CONNECTOR_ORIGIN !== 'undefined' ? CONNECTOR_ORIGIN : 'https://affiliate.livougroup.com'

const inventoryPairingSchema = z.strictObject({
  origin: z.string().url(),
  bridgeId: z.string().regex(/^[A-Za-z0-9_-]{21}$/),
  code: z.string().regex(/^wpair_[A-Za-z0-9_-]{32}$/),
})
const exec = promisify(execFile)
const platformToolsTerms = 'https://developer.android.com/studio/terms'
const require = createRequire(path.join(app.getAppPath(), 'package.json'))

let tray, runner, mcp, active, timer, root, adbExecutable, sessionAbort
let readyForExit = false, exiting = false, stopping = false, operationBusy = false, status = 'Belum berjalan'
let nativeMcp, nativeRunner, nativeTimer, nativeAbort, nativeStatus
let autoUploadScheduler, autoUploadMcp, autoUploadTimer, autoUploadAttachRetryTimer, autoUploadConsecutiveErrors = 0, autoUploadAbort, autoUploadPowerBlockerId
let autoUploadParentSignal, autoUploadParentAbortHandler
let linked = false, lastWaitingUsbReport = { key: '', at: 0 }
let manualPaused = false, plugAndPlayTimer, connectorUpdateTimer, connectorUpdateInFlight = false

function validateOrigin(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('HTTPS origin tanpa path wajib')
  }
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
  // Unified internal and native-control builds share the same DPAPI pairing directory.
  root = path.join(app.getPath('userData'), internalInventoryMode ? 'private-internal-inventory' : 'private-workspace-inventory')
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

async function selectAdb() {
  if (runner || active || nativeRunner || stopping) return false
  try {
    const ready = await cachedAdb(root)
    if (ready) { adbExecutable = ready; status = 'USB siap'; updateTray(); return true }
  } catch {
    await dialog.showMessageBox({ type: 'error', message: 'File USB connector tidak lolos pemeriksaan. Hubungi pengelola untuk memperbaiki instalasi.' })
    return false
  }
  let candidate
  const sdk = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe')
  if (sdk && await lstat(sdk).then(s => s.isFile() && !s.isSymbolicLink(), () => false)) {
    candidate = sdk
  } else {
    for (;;) {
      const choice = await dialog.showMessageBox({
        type: 'info',
        title: 'Siapkan USB sekali saja',
        message: 'Connector dapat mengunduh Android Platform-Tools langsung dari Google. Dengan memilih Setuju dan unduh, Anda menerima ketentuan Android SDK. Tidak perlu administrator atau mengubah PATH.',
        buttons: ['Setuju dan unduh', 'Baca ketentuan Google', 'Pilih adb.exe sendiri', 'Batal'],
        defaultId: 3,
        cancelId: 3,
      })
      if (choice.response === 3) return false
      if (choice.response === 1) { await shell.openExternal(platformToolsTerms); continue }
      if (choice.response === 2) break
      if (choice.response !== 0) return false
      status = 'Menyiapkan USB · mengunduh dari Google'; updateTray()
      try {
        adbExecutable = await installAdb(root)
        status = 'USB siap'; updateTray()
        return true
      } catch {
        status = 'USB belum siap'; updateTray()
        const fallback = await dialog.showMessageBox({
          type: 'error',
          title: 'Unduhan ADB gagal',
          message: 'Gagal mengunduh Android Platform-Tools. Periksa koneksi internet lalu coba lagi, atau pilih adb.exe secara manual.',
          buttons: ['Pilih adb.exe sendiri', 'Batal'],
          defaultId: 1,
          cancelId: 1,
        })
        if (fallback.response === 0) break
        return false
      }
    }
    const selected = await dialog.showOpenDialog({
      title: 'Pilih adb.exe dari Platform-Tools resmi',
      properties: ['openFile'],
      filters: [{ name: 'Android Debug Bridge', extensions: ['exe'] }],
    })
    if (selected.canceled || selected.filePaths.length !== 1) return false
    candidate = selected.filePaths[0]
  }
  if (!path.isAbsolute(candidate) || candidate.startsWith('\\\\') || candidate.includes(';') || path.basename(candidate).toLowerCase() !== 'adb.exe') {
    throw new Error('Pilih adb.exe lokal yang dipercaya')
  }
  const bytes = await boundedFile(candidate, 64 * 1024 * 1024)
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('ADB bukan executable Windows')
  // Check companion files without executing an arbitrary executable during selection.
  for (const name of ['AdbWinApi.dll', 'AdbWinUsbApi.dll']) await boundedFile(path.join(path.dirname(candidate), name), 64 * 1024 * 1024)
  const consent = await dialog.showMessageBox({
    type: 'warning',
    title: 'Gunakan ADB lokal ini?',
    message: `${candidate}\n\nPilih hanya Platform-Tools dari sumber resmi Google. Folder ini ditambahkan hanya ke PATH proses MCP, bukan PATH Windows.`,
    buttons: ['Batal', 'Gunakan ADB ini'],
    defaultId: 0,
    cancelId: 0,
  })
  if (consent.response !== 1) return false
  adbExecutable = candidate
  status = 'USB siap'; updateTray()
  return true
}

async function mobileMcpOptions(cwd = root) {
  const script = require.resolve('@mobilenext/mobile-mcp/lib/index.js')
  // The manifest is written next to the bundle that ships it.
  const bundleDirectory = customerStatus ? 'dist-customer' : nativeControlBuild ? 'dist-native-control' : 'dist'
  const manifest = JSON.parse(await readFile(path.join(app.getAppPath(), bundleDirectory, 'runtime-manifest.json'), 'utf8'))
  if (createHash('sha256').update(await readFile(script)).digest('hex') !== manifest.entrySha256 || manifest.version !== '1.0.17') {
    throw new Error('Runtime MCP berubah; start ditolak')
  }
  const runtimeRequire = createRequire(require.resolve('@mobilenext/mobile-mcp/package.json'))
  const cliRequire = createRequire(runtimeRequire.resolve('mobilecli/package.json'))
  const mobileCliExecutable = path.join(path.dirname(cliRequire.resolve('@mobilenext/mobilecli-windows-amd64/package.json')), 'mobilecli-windows-amd64.exe')
  await boundedFile(mobileCliExecutable, 100 * 1024 * 1024)
  return { nodeExecutable: process.execPath, serverScript: script, cwd, electronRunAsNode: true, mobileCliExecutable, adbExecutable }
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
const autoAvailable = () => internalInventoryMode && app.isPackaged

function autoEnabled() {
  if (!autoAvailable()) return false
  const options = loginOptions()
  // Electron 39 parses the lookup path as a command line; quote names with spaces.
  return app.getLoginItemSettings({ ...options, path: `"${options.path}"` }).launchItems.some(
    item => item.enabled && item.scope === 'user' && item.name === options.name && item.path.toLowerCase() === options.path.toLowerCase(),
  )
}

async function adbFingerprint(executable) {
  const hash = createHash('sha256')
  for (const file of [executable, ...['AdbWinApi.dll', 'AdbWinUsbApi.dll'].map(name => path.join(path.dirname(executable), name))]) {
    hash.update(createHash('sha256').update(await boundedFile(file, 64 * 1024 * 1024)).digest())
  }
  return hash.digest('hex')
}

async function verifySavedAdb(saved, checkFingerprint = false) {
  const bytes = await boundedFile(saved.adbExecutable, 64 * 1024 * 1024)
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('ADB tersimpan tidak valid')
  for (const name of ['AdbWinApi.dll', 'AdbWinUsbApi.dll']) await boundedFile(path.join(path.dirname(saved.adbExecutable), name), 64 * 1024 * 1024)
  if (checkFingerprint && saved.autoResumeAdbHash && await adbFingerprint(saved.adbExecutable) !== saved.autoResumeAdbHash) {
    throw new Error('ADB berubah; periksa Platform-Tools sebelum melanjutkan.')
  }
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

async function resumeInventory(automatic = false) {
  if (!internalInventoryMode || active || runner || nativeRunner || stopping) return
  if (automatic && !autoEnabled()) { status = 'Otomatis ditahan · pengaturan startup belum cocok'; updateTray(); return }
  const saved = await createInventoryCredentialStore(root, safeStorage).load()
  if (automatic && !saved?.autoResumeAdbHash) { status = 'Otomatis ditahan · persetujuan tersimpan belum ada'; updateTray(); return }
  if (!saved) { await dialog.showMessageBox({ type: 'info', message: 'Belum ada koneksi tersimpan. Hubungkan perangkat terlebih dahulu.' }); return }
  if (automatic) await verifySavedAdb(saved, true)
  else {
    const consent = await dialog.showMessageBox({
      type: 'question',
      title: 'Lanjutkan koneksi status perangkat?',
      message: `Server: ${saved.origin}\nPerangkat: ${saved.selectedSerial}\nADB: ${saved.adbExecutable}\n\nHanya identitas dan status perangkat yang dilaporkan. Tidak membaca layar atau menjalankan aksi HP.`,
      buttons: ['Batal', 'Lanjutkan'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (consent.response !== 1) return
    await verifySavedAdb(saved, false)
  }
  adbExecutable = saved.adbExecutable
  const client = createWorkspaceInventoryClient(validateOrigin(saved.origin), saved.bridgeId, fetch, 'internal')
  let reporting = false
  try {
    await connectMobileMcp()
    await beginInventory(client, saved.token, saved.selectedSerial)
    reporting = true
  } finally { if (!reporting) await stop() }
}

/** Android's USB tool without questions: agreeing on the website covers Google's terms (ADR-0100). */
async function prepareAdb() {
  if (adbExecutable) return true
  try {
    adbExecutable = await cachedAdb(root)
    if (!adbExecutable) {
      status = 'Menyiapkan alat USB · mengunduh dari Google'; updateTray()
      adbExecutable = await installAdb(root)
    }
    return true
  } catch {
    // Offline or blocked by a company network: fall back to asking.
    return selectAdb()
  }
}

/** First start, or a new connection: a person approves this PC in the browser, nothing else. */
async function linkComputer() {
  if (active || runner || nativeRunner || stopping) return
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Enkripsi DPAPI tidak tersedia; koneksi ditolak')
  const link = createConnectorLink(websiteOrigin, os.hostname())
  const client = createWorkspaceInventoryClient(websiteOrigin, link.bridgeId, fetch, 'internal')
  const cancelled = new AbortController(), approved = new AbortController()
  status = `Menunggu persetujuan di browser · ${link.confirmation}`; updateTray()
  await shell.openExternal(link.url)
  const prompt = (async () => {
    while (!approved.signal.aborted) {
      const choice = await dialog.showMessageBox({
        type: 'info',
        title: 'Hubungkan ke website',
        message: `Kode PC ini: ${link.confirmation}`,
        detail: 'Browser sudah terbuka. Pastikan kodenya sama, lalu tekan "Hubungkan PC ini". Jendela ini tertutup sendiri setelah berhasil.',
        buttons: ['Buka browser lagi', 'Batal'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
        signal: approved.signal,
      })
      if (approved.signal.aborted) return
      if (choice.response !== 0) { cancelled.abort(); return }
      await shell.openExternal(link.url)
    }
  })()
  let token
  try {
    ({ token } = await waitForApproval({ redeem: () => client.pair(link.code), signal: cancelled.signal }))
  } catch {
    status = 'Belum terhubung · pilih Hubungkan ke website'; updateTray()
    return
  } finally {
    approved.abort()
    await prompt.catch(() => {})
  }
  if (!(await prepareAdb())) {
    status = 'Alat USB belum siap · pilih Hubungkan ke website'; updateTray()
    return
  }
  await createInventoryCredentialStore(root, safeStorage).save({
    version: 1, origin: websiteOrigin, bridgeId: link.bridgeId, token, adbExecutable,
  })
  linked = true
  if (autoAvailable()) await changeAutoResume(true)
  status = 'PC terhubung · colok HP untuk melanjutkan'; updateTray()
  schedulePlugAndPlayWatch(250, true)
}

async function readUsbPhones(adbPath = adbExecutable) {
  const { stdout } = await exec(adbPath, ['devices', '-l'], { shell: false, windowsHide: true, timeout: 5000, maxBuffer: 65536 })
  return parseUsbPhones(stdout)
}

/** Keeps the website informed while no phone is usable yet: the PC is on, and what it is waiting for. */
async function reportWaitingUsb(saved, stdout) {
  const phones = parseUsbPhones(stdout)
  const key = phones.map(phone => `${phone.id}:${phone.state}`).join('|')
  if (key === lastWaitingUsbReport.key && Date.now() - lastWaitingUsbReport.at < 10_000) return
  lastWaitingUsbReport = { key, at: Date.now() }
  const client = createWorkspaceInventoryClient(validateOrigin(saved.origin), saved.bridgeId, fetch, 'internal')
  // A missed report is repeated in ten seconds; it never holds up the phone itself.
  await client.heartbeatDevices(saved.token, phones).catch(() => {})
}

async function connectAndPair() {
  if (nativeRunner || stopping) return
  if (customerStatus) {
    const ready = await dialog.showMessageBox({
      type: 'info',
      title: 'Hubungkan HP ke Affiliate',
      message: '1. Di website: Account → Koneksi perangkat → Buat pairing Windows, lalu unduh berkas pairing.\n2. Colok HP Android dengan kabel data (bisa lebih dari 1 HP sekaligus). Aktifkan USB debugging dan izinkan PC ini pada setiap HP.\n3. Klik Lanjutkan untuk memeriksa USB dan memilih berkas pairing.',
      buttons: ['Lanjutkan', 'Nanti'],
      defaultId: 0,
      cancelId: 1,
    })
    if (ready.response !== 0) return
  }
  if (!adbExecutable) await selectAdb()
  if (adbExecutable) await reportInventory()
}

async function reportInventory() {
  if (active || nativeRunner || stopping) return
  if (internalInventoryMode && !safeStorage.isEncryptionAvailable()) throw new Error('Enkripsi DPAPI tidak tersedia; pairing ditolak')
  if (!adbExecutable) {
    await selectAdb()
    if (!adbExecutable) return
  }
  const selected = await dialog.showOpenDialog({
    title: internalInventoryMode ? 'Buka berkas pairing perangkat' : 'Buka pairing inventory staging',
    properties: ['openFile'],
    filters: [{ name: 'Pairing JSON', extensions: ['json'] }],
  })
  if (selected.canceled || selected.filePaths.length !== 1) return
  if (runner) await stop()
  const pairing = inventoryPairingSchema.parse(JSON.parse((await boundedFile(selected.filePaths[0], 8192)).toString('utf8')))
  if (customerStatus && pairing.origin !== 'https://affiliate.livougroup.com') throw new Error('Gunakan berkas pairing dari website Affiliate.')
  const client = createWorkspaceInventoryClient(validateOrigin(pairing.origin), pairing.bridgeId, fetch, internalInventoryMode ? 'internal' : 'staging')
  let reporting = false
  try {
    await connectMobileMcp()
    const signal = sessionAbort.signal
    const inventory = await mcp.listDevices(async () => signal.throwIfAborted(), signal)
    const online = inventory.filter(device => device.state === 'online')
    if (online.length === 0) throw new Error('Hubungkan minimal satu Android fisik yang telah diotorisasi.')
    let device = online[0]
    if (online.length > 1) {
      const pick = await dialog.showMessageBox({
        type: 'question',
        title: 'Pilih HP utama untuk Pairing PC',
        message: `Terdeteksi ${online.length} HP Android online di PC ini. Pilih satu HP utama untuk mengikat koneksi Windows ini (semua HP lain tetap boleh tercolok dan otomatis ikut terbaca di scheduler):`,
        buttons: [...online.map(item => `${item.name} (${item.id})`), 'Batal'],
        defaultId: 0,
        cancelId: online.length,
        noLink: true,
      })
      if (pick.response < 0 || pick.response >= online.length) return
      device = online[pick.response]
    }
    const consent = await dialog.showMessageBox({
      type: 'question',
      title: 'Hubungkan perangkat Android?',
      message: `Perangkat: ${device.name}\nServer: ${pairing.origin}\n\nKoneksi awal hanya melaporkan identitas dan status perangkat.${internalInventoryMode ? '\n\nKoneksi tersimpan hanya untuk HP ini.' : ''}`,
      ...(autoAvailable() && { checkboxLabel: 'Sambungkan otomatis saat saya masuk Windows', checkboxChecked: Boolean(nativeControlMode) }),
      buttons: ['Batal', 'Hubungkan'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (consent.response !== 1) return
    signal.throwIfAborted()
    const fresh = await mcp.listDevices(async () => signal.throwIfAborted(), signal)
    const present = fresh.filter(item => item.state === 'online')
    if (!present.some(item => item.id === device.id)) throw new Error('Perangkat berubah; pairing dibatalkan.')
    signal.throwIfAborted()
    const { token } = await client.pair(pairing.code)
    if (internalInventoryMode) {
      await createInventoryCredentialStore(root, safeStorage).save({
        version: 1, origin: validateOrigin(pairing.origin), bridgeId: pairing.bridgeId, token, selectedSerial: device.id, adbExecutable,
      })
    }
    signal.throwIfAborted()
    if (autoAvailable()) await changeAutoResume(consent.checkboxChecked === true)
    signal.throwIfAborted()
    await beginInventory(client, token, device.id)
    reporting = true
    if (nativeControlMode && typeof schedulePlugAndPlayWatch === 'function') schedulePlugAndPlayWatch(250, true)
  } finally { if (!reporting) await stop() }
}

async function nativeDeviceInventory(native, signal) {
  const result = await native.callTool('mobile_list_available_devices', {}, async () => signal.throwIfAborted(), signal)
  if (result.isError) throw new Error('Inventory native gagal dibaca')
  const content = result.content
  if (!Array.isArray(content) || content.length !== 1 || content[0]?.type !== 'text' || typeof content[0].text !== 'string') {
    throw new Error('Inventory native tidak valid')
  }
  const listed = z.object({
    devices: z.array(z.object({ id: z.string().min(1).max(128), platform: z.string(), type: z.string(), state: z.string() }).passthrough()).max(64),
  }).passthrough().parse(JSON.parse(content[0].text))
  return listed.devices
}

async function requireAnyOnlineNativeDevice(native, signal) {
  const online = (await nativeDeviceInventory(native, signal)).filter(
    device => device.platform === 'android' && device.type === 'real' && device.state === 'online',
  )
  if (online.length === 0) {
    throw new Error('Android fisik yang terhubung tidak tersedia; kontrol agent tidak dimulai')
  }
  return online
}

async function listOnlineAdbDevices(signal) {
  signal.throwIfAborted()
  if (!adbExecutable) throw new Error('ADB belum dipilih')
  let stdout
  try { ({ stdout } = await exec(adbExecutable, ['devices', '-l'], { shell: false, windowsHide: true, timeout: 5000, maxBuffer: 65536 })) }
  catch { throw new Error('ADB tidak dapat membaca daftar perangkat native') }
  signal.throwIfAborted()
  const serials = listOnlinePhysicalAdbSerials(stdout)
  if (serials.length === 0) throw new Error('Android fisik yang terhubung tidak tersedia')
  return serials
}

async function requireAdbDevice(serial, signal) {
  // Fresh host-local check for the exact serial while the native transport is busy.
  signal.throwIfAborted()
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(serial) || serial.startsWith('-')) throw new Error('Serial perangkat native tidak valid')
  if (!adbExecutable) throw new Error('ADB belum dipilih')
  let stdout
  try { ({ stdout } = await exec(adbExecutable, ['-s', serial, 'get-state'], { shell: false, windowsHide: true, timeout: 5000, maxBuffer: 4096 })) }
  catch { throw new Error('ADB tidak dapat memastikan perangkat native tersedia') }
  signal.throwIfAborted()
  if (stdout.trim() !== 'device') throw new Error('Android fisik yang terhubung tidak tersedia')
}

async function startNativeStatusHeartbeat(saved, origin) {
  // Multi-device status heartbeat keeps all plugged-in physical Android phones fresh for /accounts & /agent-access/native.
  const readback = new MobileMcpReadOnly(await mobileMcpOptions())
  await readback.connect()
  try {
    const client = createWorkspaceInventoryClient(origin, saved.bridgeId, fetch, 'internal')
    // A second phone can be plugged in while the first one works; the website should see it too.
    const phones = { listDevices: async (...args) => addWaitingPhones(await readback.listDevices(...args), readUsbPhones) }
    const reporter = createWorkspaceInventoryReporter({ allDevices: true, token: saved.token, client, mcp: phones })
    const state = { reporter, readback, signal: nativeAbort.signal, timer: undefined }
    const report = await reporter.runOnce(state.signal)
    nativeStatus = state
    state.timer = setTimeout(() => { void nativeStatusTick() }, report.delay)
  } catch (error) {
    await readback.close().catch(() => {})
    throw error
  }
}

async function nativeStatusTick() {
  const state = nativeStatus
  if (!state || stopping) return
  let delay = 10000
  try {
    const report = await state.reporter.runOnce(state.signal)
    delay = report.delay
  } catch (error) {
    if (!stopping && !state.signal.aborted) {
      status = connectorDiagnostic(error).message
      await stop(uploadsRunning())
      if (!stopping && !(typeof manualPaused === 'boolean' && manualPaused) && typeof schedulePlugAndPlayWatch === 'function') {
        schedulePlugAndPlayWatch(5000)
      }
    }
    return
  }
  if (nativeStatus === state && !stopping) state.timer = setTimeout(() => { void nativeStatusTick() }, delay)
}

/** A phone in the middle of an upload finishes it before the connection is rebuilt. */
function uploadsRunning() {
  return (autoUploadScheduler?.activeSerials().length ?? 0) > 0
}

let websiteMisses = 0

async function nativeTick() {
  if (!nativeRunner || stopping) return
  active = nativeRunner.runOnce(nativeAbort.signal)
  let delay = 1000
  try {
    const report = await active
    delay = report.delay
    websiteMisses = 0
    if (!stopping) {
      if (report.status === 'acknowledged') {
        status = 'Siap otomatis · Kontrol Agent aktif · perintah selesai'
        updateTray()
      } else if (
        !status.includes('mengunggah') &&
        !status.includes('Auto Upload tertunda') &&
        !status.includes('Auto Upload mencoba ulang')
      ) {
        status = 'Siap otomatis · Kontrol Agent & Auto Upload aktif'
        updateTray()
      }
    }
  } catch (error) {
    // The website is restarting or the network dropped, and nothing reached the phone. Rebuilding the
    // connection would only cut off uploads, so do that when it takes longer than half a minute.
    if (!stopping && error instanceof NativeLinkError && (uploadsRunning() || ++websiteMisses <= 6)) {
      if (!status.includes('mengunggah')) {
        status = 'Menunggu website · akan mencoba lagi'
        updateTray()
      }
      nativeTimer = setTimeout(() => { void nativeTick() }, 5000)
      return
    }
    // Any other failure may have left a command unconfirmed. Its lock keeps the phone alone until that
    // command must have ended; it is never repeated.
    if (!stopping) {
      websiteMisses = 0
      status = connectorDiagnostic(error).message
      await stop(uploadsRunning())
      if (!stopping && !(typeof manualPaused === 'boolean' && manualPaused) && typeof schedulePlugAndPlayWatch === 'function') {
        schedulePlugAndPlayWatch(5000)
      }
    }
    return
  } finally { active = undefined }
  if (nativeRunner && !stopping) nativeTimer = setTimeout(() => { void nativeTick() }, delay)
}

async function startNativeControl() {
  if (!nativeControlMode || stopping || nativeRunner || nativeMcp) return
  if (typeof manualPaused === 'boolean') manualPaused = false
  // Release the status-only reporter before the native transport takes over; pairing is unchanged.
  if (runner) await stop()
  if (active || await waitForPreviousCommand()) return
  if (!safeStorage.isEncryptionAvailable()) throw new Error('DPAPI tidak tersedia')
  const saved = await createInventoryCredentialStore(root, safeStorage).load()
  if (!saved) {
    await dialog.showMessageBox({
      type: 'info',
      message: 'PC ini belum terhubung. Pilih Hubungkan ke website terlebih dahulu.',
    })
    return
  }
  const origin = validateOrigin(saved.origin)
  await verifySavedAdb(saved, true)
  adbExecutable = saved.adbExecutable
  const workspaceDir = path.join(root, 'agent-workspace')
  await mkdir(workspaceDir, { recursive: true, mode: 0o700 })
  const workspaceStat = await lstat(workspaceDir)
  if (!workspaceStat.isDirectory() || workspaceStat.isSymbolicLink()) throw new Error('Folder kerja agent tidak aman')
  const abort = nativeAbort = new AbortController()
  const signal = abort.signal
  const native = new NativeMobileMcp({ ...(await mobileMcpOptions(workspaceDir)), cwd: workspaceDir })
  let started = false
  try {
    await native.connect(signal)
    nativeMcp = native
    const sharedNative = typeof createSharedNativeMcp === 'function' ? createSharedNativeMcp(native) : native
    await requireAnyOnlineNativeDevice(sharedNative, signal)
    signal.throwIfAborted()
    const client = createNativeControlClient({ endpoint: `${origin}/api/internal-native`, credential: saved.token })
    const directory = path.join(root, 'native-control')
    const candidate = createNativeControlRunner({
      client,
      transport: sharedNative,
      store: new FileCommandStore(path.join(directory, 'command-receipts')),
      lock: createNativeHostLock(directory),
      authorizeResources: createNativeControlAuthorizer({
        listOnlineDevices: listOnlineAdbDevices,
        cwd: workspaceDir,
        platform: process.platform === 'win32' ? 'win32' : 'posix',
        verifyDevice: requireAdbDevice,
      }),
    })
    await candidate.start(signal)
    nativeRunner = candidate
    await startNativeStatusHeartbeat(saved, origin)
    let autoUploadAttached = true
    let autoUploadAttachError = undefined
    if (typeof attachAutoUploadToSharedMcp === 'function') {
      try {
        await attachAutoUploadToSharedMcp(sharedNative, saved, origin, workspaceDir, signal)
      } catch (error) {
        autoUploadAttached = false
        autoUploadAttachError = error
      }
    }
    started = true
    status = autoUploadAttached
      ? 'Siap otomatis · Kontrol Agent & Auto Upload aktif'
      : `Siap otomatis · Kontrol Agent aktif · Auto Upload tertunda (${connectorDiagnostic(autoUploadAttachError).message})`
    updateTray()
    if (!autoUploadAttached && typeof scheduleAutoUploadAttachRetry === 'function') {
      scheduleAutoUploadAttachRetry(sharedNative, saved, origin, workspaceDir, signal)
    }
    if (typeof scheduleConnectorAutoUpdate === 'function' && (typeof connectorUpdateTimer === 'undefined' || !connectorUpdateTimer)) {
      scheduleConnectorAutoUpdate(10 * 60_000)
    }
    void nativeTick()
  } finally {
    if (!started) {
      if (typeof stopAutoUploadInternal === 'function') await stopAutoUploadInternal(false).catch(() => {})
      nativeRunner = undefined
      nativeAbort?.abort()
      nativeAbort = undefined
      const statusState = nativeStatus; nativeStatus = undefined
      if (statusState) { clearTimeout(statusState.timer); await statusState.readback.close().catch(() => {}) }
      await native.close().catch(() => {})
      if (nativeMcp === native) nativeMcp = undefined
    }
  }
}

async function stopNativeControl() {
  manualPaused = true
  clearTimeout(plugAndPlayTimer)
  plugAndPlayTimer = undefined
  await stop()
  status = 'Kontrol agent dijeda manual'
  updateTray()
}

function parseAutoUploadAndroidDevices(result) {
  if (result.isError) throw new Error('Daftar perangkat Mobile MCP gagal dibaca')
  const content = result.content
  if (!Array.isArray(content) || content.length !== 1 || content[0]?.type !== 'text' || typeof content[0].text !== 'string') {
    throw new Error('Format daftar perangkat Mobile MCP tidak valid')
  }
  const listed = z.object({
    devices: z.array(
      z.object({
        id: z.string().min(1).max(128),
        name: z.string().min(1).max(100).optional(),
        platform: z.string(),
        type: z.string(),
        state: z.string(),
      }).passthrough(),
    ).max(64),
  }).passthrough().parse(JSON.parse(content[0].text))
  return listed.devices
    .filter(device => device.platform === 'android' && device.type === 'real')
    .map(device => ({
      id: device.id,
      name: (device.name ?? device.id).trim().slice(0, 100) || device.id,
      state: device.state === 'online' ? 'online' : 'offline',
    }))
}

function scheduleAutoUploadAttachRetry(sharedNative, saved, origin, workspaceDir, signal, attempt = 0) {
  if (!nativeControlMode || stopping || readyForExit || exiting || !nativeRunner || autoUploadScheduler || signal?.aborted) {
    return
  }
  clearTimeout(autoUploadAttachRetryTimer)
  const delayMs = Math.min(60_000, 15_000 * Math.pow(2, Math.min(attempt, 2)))
  autoUploadAttachRetryTimer = setTimeout(() => {
    autoUploadAttachRetryTimer = undefined
    if (!nativeControlMode || stopping || readyForExit || exiting || !nativeRunner || autoUploadScheduler || signal?.aborted) {
      return
    }
    void attachAutoUploadToSharedMcp(sharedNative, saved, origin, workspaceDir, signal)
      .then(() => {
        if (!stopping && !signal?.aborted && autoUploadScheduler) {
          status = 'Siap otomatis · Kontrol Agent & Auto Upload aktif'
          updateTray()
        }
      })
      .catch((error) => {
        if (!stopping && !signal?.aborted && nativeRunner && !autoUploadScheduler) {
          status = `Siap otomatis · Kontrol Agent aktif · Auto Upload tertunda (${connectorDiagnostic(error).message})`
          updateTray()
          scheduleAutoUploadAttachRetry(sharedNative, saved, origin, workspaceDir, signal, attempt + 1)
        }
      })
  }, delayMs)
}

async function autoUploadTick() {
  const scheduler = autoUploadScheduler
  const abort = autoUploadAbort
  if (!scheduler || !abort || stopping) return
  try {
    await scheduler.runTick(abort.signal)
    if (autoUploadConsecutiveErrors > 0) {
      autoUploadConsecutiveErrors = 0
      if (!stopping && scheduler.activeSerials().length === 0) {
        status = 'Siap otomatis · Kontrol Agent & Auto Upload aktif'
        updateTray()
      }
    }
  } catch (error) {
    if (!stopping && !abort.signal.aborted) {
      autoUploadConsecutiveErrors += 1
      const activeCount = scheduler.activeSerials().length
      const errMsg = error instanceof Error ? error.message : ''
      const isFatalSessionError =
        /\bHTTP\s+(?:401|403)\b/i.test(errMsg) || /closed|not ready|transport failed/i.test(errMsg)
      // Never tear down the shared session on transient HTTP/network poll blips or while phones are actively uploading.
      if (isFatalSessionError && activeCount === 0) {
        status = connectorDiagnostic(error).message
        await stop(false)
        if (!stopping && !(typeof manualPaused === 'boolean' && manualPaused) && typeof schedulePlugAndPlayWatch === 'function') {
          schedulePlugAndPlayWatch(5000)
        }
        return
      }
      if (activeCount === 0) {
        status = `Siap otomatis · Auto Upload mencoba ulang (${connectorDiagnostic(error).message})`
        updateTray()
      }
      const backoffMs = Math.min(60_000, 15_000 * Math.pow(2, Math.min(autoUploadConsecutiveErrors - 1, 2)))
      if (autoUploadScheduler === scheduler && !stopping && !abort.signal.aborted) {
        autoUploadTimer = setTimeout(() => { void autoUploadTick() }, backoffMs)
      }
    }
    return
  }
  if (autoUploadScheduler === scheduler && !stopping && !abort.signal.aborted) {
    autoUploadTimer = setTimeout(() => { void autoUploadTick() }, 15_000)
  }
}

async function stopAutoUploadInternal(waitForActive = true) {
  clearTimeout(autoUploadTimer)
  autoUploadTimer = undefined
  clearTimeout(autoUploadAttachRetryTimer)
  autoUploadAttachRetryTimer = undefined
  autoUploadConsecutiveErrors = 0
  if (autoUploadParentSignal && autoUploadParentAbortHandler) {
    autoUploadParentSignal.removeEventListener('abort', autoUploadParentAbortHandler)
  }
  autoUploadParentSignal = undefined
  autoUploadParentAbortHandler = undefined
  const scheduler = autoUploadScheduler
  autoUploadScheduler = undefined
  scheduler?.stop()
  if (!waitForActive) {
    autoUploadAbort?.abort()
    autoUploadAbort = undefined
  }
  if (waitForActive && scheduler) await scheduler.waitForIdle().catch(() => {})
  autoUploadAbort?.abort()
  autoUploadAbort = undefined
  if (
    autoUploadPowerBlockerId !== undefined &&
    typeof powerSaveBlocker !== 'undefined' &&
    typeof powerSaveBlocker?.stop === 'function'
  ) {
    try {
      if (!powerSaveBlocker.isStarted || powerSaveBlocker.isStarted(autoUploadPowerBlockerId)) {
        powerSaveBlocker.stop(autoUploadPowerBlockerId)
      }
    } catch {}
  }
  autoUploadPowerBlockerId = undefined
  const mcpInstance = autoUploadMcp
  autoUploadMcp = undefined
  await mcpInstance?.close().catch(() => {})
}

async function attachAutoUploadToSharedMcp(sharedNative, saved, origin, _workspaceDir, signal) {
  if (!nativeControlMode || stopping || autoUploadScheduler) return
  const stagingRoot = path.join(root, 'mobile-upload-staging')
  await mkdir(stagingRoot, { recursive: true, mode: 0o700 })
  const stagingStat = await lstat(stagingRoot)
  if (!stagingStat.isDirectory() || stagingStat.isSymbolicLink()) throw new Error('Folder staging media tidak aman')
  await sweepStaleLocalStaging(stagingRoot).catch(() => 0)

  const abort = autoUploadAbort = new AbortController()
  const onParentAbort = () => abort.abort(signal?.reason)
  autoUploadParentSignal = signal
  autoUploadParentAbortHandler = onParentAbort
  if (signal) {
    if (signal.aborted) abort.abort(signal.reason)
    else signal.addEventListener('abort', onParentAbort, { once: true })
  }
  const uploadSignal = abort.signal
  // Co-hosted mode shares nativeMcp; stopAutoUploadInternal must never close nativeMcp directly.
  autoUploadMcp = undefined
  let started = false
  try {
    const invokeTool = confirmAppLaunches(createSerializedMobileToolTransport(sharedNative))
    const listAndroidDevices = async (listSignal) =>
      parseAutoUploadAndroidDevices(await invokeTool('', 'mobile_list_available_devices', {}, listSignal))
    const initialDevices = await listAndroidDevices(uploadSignal)
    const onlineDevices = initialDevices.filter(device => device.state === 'online')
    uploadSignal.throwIfAborted()

    const runAdb = createAdbCommandRunner(adbExecutable)
    // Sweep abandoned staging directories from prior unexpected shutdowns across all attached phones.
    await Promise.all(
      onlineDevices.map(item => sweepOrphanRemoteUploadDirs(runAdb, item.id, uploadSignal).catch(() => {})),
    )

    const inventoryClient = createWorkspaceInventoryClient(origin, saved.bridgeId, fetch, 'internal')
    let runningBundleSha256 = undefined
    try {
      const bundleDirName = customerStatus ? 'dist-customer' : nativeControlBuild ? 'dist-native-control' : 'dist'
      const runningBundlePath = path.join(app.getAppPath(), bundleDirName, 'main.cjs')
      runningBundleSha256 = createHash('sha256').update(await readFile(runningBundlePath)).digest('hex')
    } catch {
      // Dev mode or non-bundled launch omits bundle hash reporting.
    }
    let latestMobileCalibration = undefined
    const getCalibration = () => latestMobileCalibration
    const jobsClient = createMobileUploadJobsClient({
      origin,
      credential: saved.token,
      fetch,
      connectorBundleSha256: runningBundleSha256,
      onCalibration: (nextCalibration) => {
        latestMobileCalibration = nextCalibration
      },
    })
    const mediaStager = createMobileMediaStager({
      origin,
      credential: saved.token,
      stagingRoot,
      cacheRoot: path.join(root, 'mobile-media-cache'),
      runAdb,
      fetch,
    })
    const captureFailureScreenshot = (serial) => captureAdbFailureScreenshot(adbExecutable, serial)
    const uploadDriver = createDefaultMobileMcpUploadDriver(invokeTool, {
      readDeviceClipboard: (serial, clipSignal) => readAndroidClipboardText(runAdb, serial, clipSignal),
      captureFailureScreenshot,
      getCalibration,
      prepareUploadWithFlow: createUploadFlowPreparer(invokeTool, { getCalibration, captureFailureScreenshot }),
    })
    const metricsReader = createDefaultMobileMetricsReader(invokeTool, { getCalibration })
    const accountChecker = createDefaultDeviceAccountChecker(invokeTool, { getCalibration })
    const flowRunner = createMobileFlowRunner(invokeTool, { getCalibration, captureFailureScreenshot })
    const candidate = createMultiDeviceUploadScheduler({
      jobsClient,
      mediaStager,
      listDevices: listAndroidDevices,
      uploadDriver,
      metricsReader,
      accountChecker,
      flowRunner,
      heartbeatDevices: async (devices, heartbeatSignal) =>
        inventoryClient.heartbeatDevices(saved.token, await addWaitingPhones(devices, readUsbPhones), heartbeatSignal),
      collectDeviceTelemetry: (serials, telemetrySignal) =>
        Promise.all(
          serials.map(serial => probeAndroidDeviceTelemetry(runAdb, serial, telemetrySignal)),
        ),
      prepareDevice: (job, prepSignal) =>
        wakeAndPrepareAndroidDevice(runAdb, job.deviceSerial, {
          checkStorage: job.jobKind !== 'tiktok_cart' && job.jobKind !== 'mobile_comment',
          signal: prepSignal,
        }),
      prepareDeviceForMetrics: (serial, prepSignal) =>
        wakeAndPrepareAndroidDevice(runAdb, serial, {
          checkStorage: false,
          signal: prepSignal,
        }),
      captureFallbackScreenshot: captureFailureScreenshot,
      onStatusChange: (nextStatus) => {
        // Every change, so "mengunggah" also goes away again once the phone is done.
        const next = `Siap otomatis · ${nextStatus}`
        if (!stopping && autoUploadScheduler === candidate && status !== next) {
          status = next
          updateTray()
        }
      },
    })
    if (typeof powerSaveBlocker !== 'undefined' && typeof powerSaveBlocker?.start === 'function') {
      autoUploadPowerBlockerId = powerSaveBlocker.start('prevent-app-suspension')
    }
    autoUploadScheduler = candidate
    try {
      await candidate.runTick(uploadSignal)
    } catch (error) {
      if (uploadSignal.aborted) throw error
    }
    started = true
    autoUploadTimer = setTimeout(() => { void autoUploadTick() }, 15_000)
  } finally {
    if (!started) {
      signal?.removeEventListener('abort', onParentAbort)
      await stopAutoUploadInternal(false)
    }
  }
}

async function startAutoUploadScheduler() {
  manualPaused = false
  await startNativeControl()
}

async function stopAutoUploadScheduler() {
  await stopNativeControl()
}

async function tick() {
  if (!runner || stopping) return
  active = runner.runOnce(sessionAbort?.signal)
  let delay = 10000
  try {
    const report = await active
    if (!stopping && runner) { delay = report.delay; status = report.status; updateTray() }
  } catch (error) {
    if (!stopping) { status = connectorDiagnostic(error).message; await stop(false) }
    return
  } finally { active = undefined }
  if (runner && !stopping) timer = setTimeout(() => { void tick() }, delay)
}

async function stop(waitForActive = true) {
  stopping = true; clearTimeout(plugAndPlayTimer); plugAndPlayTimer = undefined
  clearTimeout(connectorUpdateTimer); connectorUpdateTimer = undefined
  sessionAbort?.abort(); clearTimeout(timer); runner?.stop(); runner = undefined
  // Native control shares the stop switch: wait for active auto-upload workers before closing
  // the shared native transport so in-flight jobs can finish cleanly. Receipts and an uncertain
  // host lock are deliberately preserved.
  clearTimeout(nativeTimer); nativeTimer = undefined
  nativeRunner = undefined
  if (!waitForActive) {
    nativeAbort?.abort(); nativeAbort = undefined
  }
  if (typeof stopAutoUploadInternal === 'function') await stopAutoUploadInternal(waitForActive)
  nativeAbort?.abort(); nativeAbort = undefined
  const statusState = nativeStatus; nativeStatus = undefined
  if (statusState) { clearTimeout(statusState.timer); await statusState.readback.close().catch(() => {}) }
  await nativeMcp?.close(); nativeMcp = undefined
  await mcp?.close(); mcp = undefined
  if (waitForActive) await active?.catch(() => {})
  stopping = false; updateTray()
  if (!readyForExit && !exiting && !connectorUpdateTimer && typeof scheduleConnectorAutoUpdate === 'function') {
    scheduleConnectorAutoUpdate(10 * 60_000)
  }
}

function guarded(fn) {
  return () => {
    if (operationBusy) return
    operationBusy = true; updateTray()
    void fn()
      .catch(async error => {
        await stop()
        status = connectorDiagnostic(error).message
        await dialog.showMessageBox({ type: 'error', message: status })
      })
      .finally(() => { operationBusy = false; updateTray() })
  }
}

function scheduleConnectorAutoUpdate(delayMs = 10 * 60_000) {
  if (!nativeControlMode || !app.isPackaged || stopping || readyForExit || exiting) return
  clearTimeout(connectorUpdateTimer)
  connectorUpdateTimer = setTimeout(() => {
    connectorUpdateTimer = undefined
    void runConnectorAutoUpdate(false).finally(() => {
      if (!stopping && !readyForExit && !exiting && !connectorUpdateTimer) {
        scheduleConnectorAutoUpdate(10 * 60_000)
      }
    })
  }, delayMs)
}

function formatConnectorUpdateError(error) {
  if (error instanceof Error) {
    if (/^(?:Pemeriksaan pembaruan connector gagal \(HTTP \d{3}\)|Gagal mengunduh pembaruan connector \(HTTP \d{3}\)|Ukuran bundel pembaruan connector tidak sesuai manifest|Integritas SHA-256 bundel pembaruan connector tidak cocok|Header integritas SHA-256 pembaruan connector tidak cocok)$/.test(error.message)) {
      return error.message
    }
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'Pemeriksaan pembaruan melewati batas waktu jaringan. Coba lagi saat koneksi stabil.'
    }
  }
  return connectorDiagnostic(error).message
}

async function runConnectorAutoUpdate(interactive) {
  if (!nativeControlMode || connectorUpdateInFlight || stopping || readyForExit) return null
  if (!safeStorage.isEncryptionAvailable()) {
    if (interactive) {
      await dialog.showMessageBox({ type: 'error', message: 'Enkripsi DPAPI Windows tidak tersedia untuk memeriksa pembaruan.' })
    }
    return null
  }
  const saved = await createInventoryCredentialStore(root, safeStorage).load().catch(() => null)
  if (!saved) {
    if (interactive) {
      await dialog.showMessageBox({ type: 'info', message: 'Hubungkan ke website terlebih dahulu sebelum memeriksa pembaruan.' })
    }
    return null
  }
  const bundleDirName = customerStatus ? 'dist-customer' : nativeControlBuild ? 'dist-native-control' : 'dist'
  const bundlePath = path.join(app.getAppPath(), bundleDirName, 'main.cjs')
  const runtimeManifestPath = path.join(app.getAppPath(), bundleDirName, 'runtime-manifest.json')
  const stateFilePath = path.join(root, 'connector-update-state.json')
  const isLocked = () => isNativeHostLocked(path.join(root, 'native-control'))

  const isConnectorIdle = async () => {
    if (stopping || readyForExit || (!interactive && operationBusy)) return false
    if ((autoUploadScheduler?.activeSerials().length ?? 0) > 0) return false
    return !(await isLocked())
  }

  connectorUpdateInFlight = true
  try {
    const result = await checkAndApplyConnectorUpdate({
      origin: validateOrigin(saved.origin),
      credential: saved.token,
      bundlePath,
      runtimeManifestPath,
      stateFilePath,
      isIdle: isConnectorIdle,
      prepareForSwap: async () => {
        manualPaused = true
        await stop(true)
        if (await isLocked()) {
          manualPaused = false
          schedulePlugAndPlayWatch(5000)
          return false
        }
        return true
      },
      relaunch: () => {
        readyForExit = true
        app.releaseSingleInstanceLock()
        app.relaunch()
        app.exit(0)
      },
    })
    if (interactive) {
      const msg =
        result.status === 'up_to_date'
          ? `Connector sudah versi terbaru (${result.bundleSha256.slice(0, 10)}).`
          : result.status === 'deferred_busy'
            ? 'HP sedang sibuk menjalankan tugas — pembaruan akan dicoba otomatis saat perangkat idle.'
            : result.status === 'incompatible_runtime'
              ? `Pembaruan memerlukan installer penuh (.exe) karena versi Mobile MCP berubah (${result.expectedMcpVersion} → ${result.remoteMcpVersion}).`
              : result.status === 'cooldown'
                ? 'Pembaruan terbaru baru saja diterapkan. Tunggu beberapa menit sebelum memeriksa ulang.'
                : result.status === 'unwritable'
                  ? result.reason
                  : 'Pembaruan berhasil diunduh dan sedang memuat ulang connector...'
      await dialog.showMessageBox({ type: 'info', title: 'Pembaruan Connector', message: msg })
    }
    return result
  } catch (error) {
    if (interactive) {
      await dialog.showMessageBox({ type: 'error', title: 'Pembaruan Connector', message: formatConnectorUpdateError(error) })
    }
    return null
  } finally {
    connectorUpdateInFlight = false
  }
}

async function checkConnectorUpdateManual() {
  await runConnectorAutoUpdate(true)
}

let lastAdbRecoveryAt = 0

function isWedgedAdbError(error) {
  if (!error || typeof error !== 'object') return false
  const parts = [
    typeof error.message === 'string' ? error.message : '',
    typeof error.stderr === 'string' ? error.stderr : '',
    typeof error.stdout === 'string' ? error.stdout : '',
    typeof error.code === 'string' ? error.code : '',
  ].join(' ')
  return /(?:protocol fault|connection reset|cannot connect to daemon|daemon not running|ETIMEDOUT|killed)/i.test(parts)
}

/**
 * Self-heals a wedged local ADB daemon on tcp:5037 (e.g. after sleep or emulator port collision).
 * Runs strictly while idle (no active upload jobs or native host lock) with a 60s cooldown.
 */
async function recoverWedgedAdbServer(adbPath, error) {
  if (!adbPath || !isWedgedAdbError(error)) return false
  if (nativeRunner || nativeMcp || (autoUploadScheduler?.activeSerials().length ?? 0) > 0) return false
  const now = Date.now()
  if (now - lastAdbRecoveryAt < 60_000) return false
  if (await isNativeHostLocked(path.join(root, 'native-control'))) return false
  lastAdbRecoveryAt = now
  try {
    await exec(adbPath, ['kill-server'], { shell: false, windowsHide: true, timeout: 6000, maxBuffer: 8192 }).catch(() => {})
    await exec(adbPath, ['start-server'], { shell: false, windowsHide: true, timeout: 8000, maxBuffer: 8192 })
    return true
  } catch {
    return false
  }
}

async function diagnoseAdb() {
  if (!adbExecutable && internalInventoryMode && safeStorage.isEncryptionAvailable()) {
    const saved = await createInventoryCredentialStore(root, safeStorage).load().catch(() => null)
    if (saved) {
      try { await verifySavedAdb(saved, true); adbExecutable = saved.adbExecutable } catch {}
    }
  }
  if (!adbExecutable) {
    const ready = await selectAdb()
    if (!ready || !adbExecutable) return
  }
  let message
  try {
    let stdout
    try {
      ({ stdout } = await exec(adbExecutable, ['devices', '-l'], { shell: false, windowsHide: true, timeout: 8000, maxBuffer: 65536 }))
    } catch (firstError) {
      const recovered = await recoverWedgedAdbServer(adbExecutable, firstError)
      if (!recovered) throw firstError
      ({ stdout } = await exec(adbExecutable, ['devices', '-l'], { shell: false, windowsHide: true, timeout: 8000, maxBuffer: 65536 }))
    }
    const counts = summarizeAdbInventory(stdout)
    message = `ADB: ${counts.online} device siap, ${counts.unauthorized} menunggu izin USB, ${counts.offline} offline.\nDaftar kosong bukan bukti HP siap. Jika ADB siap tetapi inventory web kosong, hentikan lalu periksa sesi MCP; jangan ulangi job yang belum pasti.`
  } catch {
    message = 'Diagnosis ADB gagal. Periksa executable dan kabel; output mentah tidak ditampilkan.'
  }
  await dialog.showMessageBox({ type: 'info', title: 'Diagnosis USB (tanpa membaca layar)', message })
}

function schedulePlugAndPlayWatch(delayMs = 5000, clearManualPause = false) {
  if (!nativeControlMode || stopping) return
  if (clearManualPause) manualPaused = false
  if (manualPaused) return
  clearTimeout(plugAndPlayTimer)
  plugAndPlayTimer = setTimeout(() => {
    plugAndPlayTimer = undefined
    void plugAndPlayWatchTick()
  }, delayMs)
}

/** After a crash or a lost confirmation: hold back until the last command must have ended, then go on. */
async function waitForPreviousCommand() {
  if (!(await isNativeHostLocked(path.join(root, 'native-control')))) return false
  status = 'Menunggu perintah terakhir berakhir · lanjut otomatis'
  updateTray()
  schedulePlugAndPlayWatch(5000)
  return true
}

async function plugAndPlayWatchTick() {
  if (!nativeControlMode || manualPaused || stopping || nativeRunner || nativeMcp) return
  if (operationBusy) {
    schedulePlugAndPlayWatch(5000)
    return
  }
  if (!safeStorage.isEncryptionAvailable()) {
    status = 'Enkripsi DPAPI Windows tidak tersedia'
    updateTray()
    return
  }
  const saved = await createInventoryCredentialStore(root, safeStorage).load().catch(() => null)
  linked = Boolean(saved)
  if (!saved) {
    status = 'Belum terhubung · pilih Hubungkan ke website'
    updateTray()
    return
  }
  try {
    await verifySavedAdb(saved, Boolean(saved.autoResumeAdbHash))
  } catch (error) {
    status = connectorDiagnostic(error).message
    updateTray()
    return
  }
  if (autoAvailable() && !saved.autoResumeAdbHash) {
    await changeAutoResume(true).catch(() => {})
  }
  if (await waitForPreviousCommand()) return
  let onlineSerials = []
  let usbOutput = ''
  try {
    const { stdout } = await exec(saved.adbExecutable, ['devices', '-l'], {
      shell: false,
      windowsHide: true,
      timeout: 4000,
      maxBuffer: 65536,
    })
    usbOutput = stdout
    onlineSerials = listOnlinePhysicalAdbSerials(stdout)
  } catch (adbError) {
    onlineSerials = []
    const recovered = typeof recoverWedgedAdbServer === 'function'
      ? await recoverWedgedAdbServer(saved.adbExecutable, adbError)
      : false
    if (recovered) {
      try {
        const { stdout } = await exec(saved.adbExecutable, ['devices', '-l'], {
          shell: false,
          windowsHide: true,
          timeout: 4000,
          maxBuffer: 65536,
        })
        onlineSerials = listOnlinePhysicalAdbSerials(stdout)
      } catch {
        onlineSerials = []
      }
    }
  }
  const usbReady = onlineSerials.length > 0
  if (manualPaused || stopping || nativeRunner || nativeMcp) return
  if (!usbReady) {
    status = 'Siap otomatis · menunggu HP dicolokkan ke USB...'
    updateTray()
    if (typeof reportWaitingUsb === 'function') await reportWaitingUsb(saved, usbOutput)
    if (manualPaused || stopping) return
    schedulePlugAndPlayWatch(5000)
    return
  }
  if (operationBusy) {
    schedulePlugAndPlayWatch(5000)
    return
  }
  operationBusy = true
  updateTray()
  try {
    await startNativeControl()
  } catch (error) {
    await stop(false)
    status = connectorDiagnostic(error).message
    if (!manualPaused && !stopping) schedulePlugAndPlayWatch(5000)
  } finally {
    operationBusy = false
    updateTray()
  }
}

function updateTray() {
  if (!tray) return
  const idle = !stopping && !operationBusy
  const help = [
    ...(nativeControlMode ? [{ label: 'Periksa pembaruan', enabled: idle, click: guarded(checkConnectorUpdateManual) }] : []),
    { label: 'Periksa sambungan USB', enabled: idle, click: guarded(diagnoseAdb) },
    // For a connection that was removed on the website, or a PC that moves to another workspace.
    ...(nativeControlMode && linked ? [{ label: 'Hubungkan ulang ke website', enabled: idle && !nativeRunner, click: guarded(linkComputer) }] : []),
    { label: 'Pakai berkas pairing...', enabled: idle && !nativeRunner, click: guarded(connectAndPair) },
  ]
  const items = [
    { label: status, enabled: false },
    ...(nativeControlMode && !linked ? [{ label: 'Hubungkan ke website', enabled: idle, click: guarded(linkComputer) }] : []),
    ...(nativeControlMode && linked
      ? [
          { label: 'Siapkan HP di website', click: () => { void shell.openExternal(`${websiteOrigin}/accounts?tab=devices`) } },
          nativeRunner
            ? { label: 'Jeda', enabled: idle, click: guarded(stopNativeControl) }
            : { label: 'Lanjutkan', enabled: idle, click: guarded(startNativeControl) },
        ]
      : []),
    { label: 'Bantuan', submenu: help },
    { type: 'separator' },
    { label: 'Keluar', click: () => app.quit() },
  ]
  tray.setToolTip(`Affiliate Phone Connector · ${status}`)
  tray.setContextMenu(Menu.buildFromTemplate(items))
}

app.on('window-all-closed', () => {})
app.on('before-quit', event => { if (!readyForExit) { event.preventDefault(); exiting = true; manualPaused = true; void stop().finally(() => { readyForExit = true; app.quit() }) } })
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(async () => {
  if (process.platform !== 'win32') throw new Error('Connector ini hanya untuk Windows')
  await secureDirectory()
  const icon = nativeImage.createFromBitmap(drawTrayIcon(), { width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE, scaleFactor: 2 })
  tray = new Tray(icon); updateTray()
  if (nativeControlMode && app.isPackaged) scheduleConnectorAutoUpdate(45_000)
  // Only a PC with nothing saved is new. One whose saved connection cannot be read right now is not.
  const newComputer = await createInventoryCredentialStore(root, safeStorage).load().then(saved => !saved, () => false)
  linked = !newComputer
  if (nativeControlMode && newComputer) guarded(linkComputer)()
  else if (nativeControlMode) schedulePlugAndPlayWatch(0)
  else if (autoAvailable() && process.argv.includes('--resume-status')) guarded(() => resumeInventory(true))()
  else if (customerStatus) guarded(async () => {
    if (await createInventoryCredentialStore(root, safeStorage).load()) await resumeInventory()
    else await connectAndPair()
  })()
}).catch(async () => {
  await dialog.showMessageBox({ type: 'error', message: 'Connector tidak dapat memverifikasi penyimpanan Windows yang aman. Tidak dijalankan.' })
  app.quit()
})
