import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'

const file = (name: string) => readFile(new URL(`../apps/device-connector/${name}`, import.meta.url), 'utf8')

/** Packaging assertions only: no installer is built, no dependency is installed and no
 * device/network call is made. The real esbuild bundle is a separate local command. */
it('compiles native control in only through a deliberate non-customer build profile', async () => {
  const build = await file('build.mjs')
  expect(build).toContain("const nativeControl = process.argv.includes('--native-control')")
  expect(build).toContain("if (customer && nativeControl) throw new Error('--customer and --native-control are mutually exclusive')")
  expect(build).toContain("const output = customer ? 'dist-customer' : nativeControl ? 'dist-native-control' : 'dist'")
  expect(build).toContain('define: { CUSTOMER_STATUS_BUILD: String(customer), NATIVE_CONTROL_BUILD: String(nativeControl), CONNECTOR_ORIGIN: JSON.stringify(websiteOrigin) }')
  expect(build).not.toMatch(/NATIVE_CONTROL_BUILD: String\(true\)/)
})

it('enables plug-and-play startup for internal builds while keeping customer builds strictly status-only', async () => {
  const source = await file('main.mjs')
  expect(source).toContain("const nativeControlBuild = typeof NATIVE_CONTROL_BUILD !== 'undefined' && NATIVE_CONTROL_BUILD")
  expect(source).toContain('const nativeControlMode = !customerStatus && !stagingInventoryMode')
  expect(source).toContain('if (!internalInventoryMode || active || runner || nativeRunner || stopping) return')
  expect(source).toContain('const autoAvailable = () => internalInventoryMode && app.isPackaged')
  // Internal builds auto-arm the plug-and-play USB watcher (still gated by ADB hash + native-host.lock);
  // customer builds compile customerStatus=true so nativeControlMode is always false and stay strictly status-only.
  // A PC nobody connected yet asks for approval first; every other start goes straight to the phones.
  expect(source).toContain('if (nativeControlMode && newComputer) guarded(linkComputer)()')
  expect(source).toContain('else if (nativeControlMode) schedulePlugAndPlayWatch(0)')
  expect(source).toContain("else if (autoAvailable() && process.argv.includes('--resume-status')) guarded(() => resumeInventory(true))()")
  expect(source).not.toMatch(/whenReady[\s\S]{0,400}startNativeControl/)
  // Shared serialized MCP wrapper co-hosts Kontrol Agent + Multi-HP Auto Upload simultaneously.
  expect(source).toContain('createSharedNativeMcp')
  expect(source).toContain('attachAutoUploadToSharedMcp')
  // The Windows login item stays a clean user-scoped startup command line without native-control CLI flags.
  expect(source).toContain("const loginOptions = () => ({ name: 'AffiliateInventoryStatus', path: process.execPath, args: ['--internal-inventory', '--resume-status'] })")
  expect(source).not.toMatch(/args: \[[^\]]*--native-control/)
  // Unified internal and native-control builds share the same DPAPI pairing directory.
  expect(source).toContain("internalInventoryMode ? 'private-internal-inventory' : 'private-workspace-inventory'")
  // Sandboxed agent workspace + unified tray action + dead modes removed.
  expect(source).toContain("path.join(root, 'agent-workspace')")
  expect(source).toContain("label: 'Lanjutkan'")
  expect(source).not.toContain('startWorkspaceLaunch')
  expect(source).not.toContain('startWorkspaceCatalog')
  // The runtime manifest is read from the bundle directory that actually shipped it.
  expect(source).toContain("const bundleDirectory = customerStatus ? 'dist-customer' : nativeControlBuild ? 'dist-native-control' : 'dist'")
})

it('packages the unified internal builder and native candidate under the same internal appId and dist-native-control bundle', async () => {
  const [internalBuilder, nativeBuilder] = await Promise.all([
    file('internal-test-builder.json').then(JSON.parse),
    file('internal-native-control-builder.json').then(JSON.parse),
  ])
  expect(nativeBuilder.appId).toBe(internalBuilder.appId)
  expect(nativeBuilder.productName).toBe(internalBuilder.productName)
  expect(nativeBuilder.extraMetadata.name).toBe(internalBuilder.extraMetadata.name)
  expect(internalBuilder.extraMetadata.main).toBe('dist-native-control/main.cjs')
  expect(nativeBuilder.extraMetadata.main).toBe('dist-native-control/main.cjs')
  expect(nativeBuilder.directories.output).toBe('release-internal-native-control')
  expect(nativeBuilder.directories.output).not.toBe(internalBuilder.directories.output)
  expect(nativeBuilder.forceCodeSigning).toBe(false)
  expect(nativeBuilder.win.signAndEditExecutable).toBe(false)
  expect(nativeBuilder.publish).toBeUndefined()
  expect(nativeBuilder.version).toBeUndefined()
  expect(nativeBuilder.extraMetadata.version).toBeUndefined()
  expect(internalBuilder.files).toContain('dist-native-control/**')
  expect(nativeBuilder.files).toContain('dist-native-control/**')
  expect(nativeBuilder.files).not.toContain('dist-customer/**')
  expect(nativeBuilder.nsis.artifactName).toContain('KONTROL-INTERNAL-UNSIGNED')
  expect(nativeBuilder.nsis.artifactName).not.toContain('UJI-INTERNAL')
  expect(nativeBuilder.nsis.artifactName).not.toBe(internalBuilder.nsis.artifactName)
})

it('ships customers the complete app, signed, and preserves explicit build scripts', async () => {
  const [customerBuilder, internalBuilder, manifest] = await Promise.all([
    file('customer-builder.json').then(JSON.parse),
    file('internal-test-builder.json').then(JSON.parse),
    file('package.json').then(JSON.parse),
  ])
  // ADR-0100: what a customer downloads must be able to upload, not only report a status.
  expect(customerBuilder.extraMetadata.main).toBe('dist-native-control/main.cjs')
  expect(customerBuilder.files).toContain('dist-native-control/**')
  expect(customerBuilder.nsis.runAfterFinish).toBe(true)
  expect(internalBuilder.extraMetadata.main).toBe('dist-native-control/main.cjs')
  expect(customerBuilder.forceCodeSigning).toBe(true)
  expect(manifest.version).toBe('0.1.2')
  expect(manifest.scripts.bundle).toBe('node preflight.mjs && node build.mjs')
  expect(manifest.scripts['bundle:native-control']).toBe('node preflight.mjs && node build.mjs --native-control')
  expect(manifest.scripts['pack:native-control:unpacked']).toBe('pnpm bundle:native-control && electron-builder --config internal-native-control-builder.json --win --x64 --dir --publish never')
  expect(manifest.scripts['pack:native-control']).toContain('internal-native-control-builder.json')
  expect(manifest.scripts['pack:native-control']).toContain('--publish never')
  expect(manifest.scripts['pack:customer']).toBe('node preflight.mjs --installer && node build.mjs --native-control && electron-builder --config customer-builder.json --win nsis --x64 --publish never')
  expect(manifest.scripts['pack:win']).toBe('node preflight.mjs --installer && pnpm bundle && electron-builder --win nsis --x64 --publish never')
})
