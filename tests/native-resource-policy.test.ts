import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { nativeCommandResources, nativeFileIdentity } from '@/connector/protocol/native-resources'
import { nativeValueDigest } from '@/connector/protocol/native-mobile-session'
import { createNativeResourceAuthorizer, enforceNativeResources } from '@/connector/core/native-resource-policy'

const scope = { workspaceId: 'a', bridgeId: 'b', generation: 1, sessionId: 's', catalogDigest: 'a'.repeat(64), expiresAt: new Date(Date.now()+60_000).toISOString() }
const owner = { ...scope, expiresAt: scope.expiresAt, devices: ['ANDROID-A'], hostInventory: true, cloudAccount: true, cloudAllocation: true, cloudDevices: ['CLOUD-A'], recordingDevices: ['ANDROID-A'], extensions: [], files: [{ mode: 'read' as const, path: 'C:\\sandbox\\input.apk' }, { mode: 'write' as const, path: 'C:\\sandbox\\screen.png' }], cwd: 'C:\\sandbox', platform: 'win32' as const }

it('interprets native file and recording fields without substituting or mutating arguments', () => {
  const args = { device: 'ANDROID-A', output: 'capture.mp4', timeLimit: 300 }
  expect(nativeCommandResources('mobile_start_screen_recording', args)).toEqual([{ kind:'device',device:'ANDROID-A' }, { kind:'recording',device:'ANDROID-A' }, { kind:'file',mode:'write',path:'capture.mp4' }])
  expect(args).toEqual({ device: 'ANDROID-A', output: 'capture.mp4', timeLimit: 300 })
  expect(nativeCommandResources('mobile_release_remote_device',{device:'CLOUD-A'})).toContainEqual({kind:'cloud-release',device:'CLOUD-A'})
})
it('checks each native batch step including an overriding nested device and file argument', async () => {
  const batch = { device:'ANDROID-A', steps:[{name:'mobile_install_app',arguments:{path:'input.apk'}},{name:'mobile_type_keys',arguments:{device:'OTHER',text:'test'}}] }
  const checkFile = vi.fn(async () => {})
  await expect(enforceNativeResources(scope, {name:'mobile_batch_commands',arguments:batch},owner,checkFile)).rejects.toThrow(/device/)
  expect(batch.steps[1].arguments.device).toBe('OTHER')
  expect(() => nativeCommandResources('mobile_batch_commands',{device:'ANDROID-A',steps:[{name:'mobile_batch_commands',arguments:{}}]})).toThrow(/batch/)
})
it('accepts exact owned files and devices but does not treat device permission as host/cloud/file permission', async () => {
  const checkFile = vi.fn(async () => {})
  await enforceNativeResources(scope,{name:'mobile_install_app',arguments:{device:'ANDROID-A',path:'.\\input.apk'}},owner,checkFile)
  expect(checkFile).toHaveBeenCalledWith({mode:'read',path:'.\\input.apk'},'c:\\sandbox\\input.apk')
  // Session-level cloudAllocation authorizes releasing allocated cloud devices; revoking cloudAllocation rejects unknown cloud devices.
  await expect(enforceNativeResources(scope,{name:'mobile_release_remote_device',arguments:{device:'CLOUD-OTHER'}},owner,checkFile)).resolves.toBeUndefined()
  for (const [name,args,deny] of [
    ['mobile_list_available_devices',{}, {hostInventory:false}],
    ['mobile_allocate_remote_device',{platform:'android'}, {cloudAllocation:false}],
    ['mobile_release_remote_device',{device:'CLOUD-OTHER'}, {cloudAllocation:false}],
    ['mobile_save_screenshot',{device:'ANDROID-A',saveTo:'../outside.png'}, {}],
    ['mobile_native_new',{}, {}],
  ] as const) await expect(enforceNativeResources(scope,{name,arguments:args},{...owner,...deny},checkFile)).rejects.toThrow()
})
it('sandboxes workspace files inside cwd when allowWorkspaceFiles is enabled and rejects traversal or external paths', async () => {
  const checkFile = vi.fn(async () => {})
  const sandboxOwner = { ...owner, files: [], allowWorkspaceFiles: true }
  await enforceNativeResources(scope, { name: 'mobile_save_screenshot', arguments: { device: 'ANDROID-A', saveTo: 'snap.png' } }, sandboxOwner, checkFile)
  expect(checkFile).toHaveBeenLastCalledWith({ mode: 'write', path: 'snap.png' }, 'c:\\sandbox\\snap.png')
  await enforceNativeResources(scope, { name: 'mobile_start_screen_recording', arguments: { device: 'ANDROID-A', output: 'sub\\clip.mp4' } }, sandboxOwner, checkFile)
  expect(checkFile).toHaveBeenLastCalledWith({ mode: 'write', path: 'sub\\clip.mp4' }, 'c:\\sandbox\\sub\\clip.mp4')
  checkFile.mockClear()
  for (const badPath of ['../outside.png', '..\\escape.png', 'D:\\other\\file.png', '.']) {
    await expect(enforceNativeResources(scope, { name: 'mobile_save_screenshot', arguments: { device: 'ANDROID-A', saveTo: badPath } }, sandboxOwner, checkFile)).rejects.toThrow(/outside workspace root/)
  }
  expect(checkFile).not.toHaveBeenCalled()
})
it('rejects wrong scope, stale generation, expired resource ownership and failed filesystem verification', async () => {
  const command={name:'mobile_install_app',arguments:{device:'ANDROID-A',path:'input.apk'}}
  for(const change of [{workspaceId:'wrong'},{bridgeId:'wrong'},{generation:2},{sessionId:'wrong'},{catalogDigest:'f'.repeat(64)},{expiresAt:new Date(1).toISOString()}]) await expect(enforceNativeResources(scope,command,{...owner,...change},async()=>{})).rejects.toThrow()
  await expect(enforceNativeResources(scope,command,owner,async()=>{throw new Error('Reparse point')})).rejects.toThrow('Reparse point')
})
it('re-resolves ownership for each claim and isolates policy from caller mutation', async () => {
  const command = {name:'mobile_install_app',arguments:{device:'ANDROID-A',path:'input.apk'}}
  const claim = {session:scope,jobId:'job',claimToken:'a'.repeat(43),expiresAt:scope.expiresAt,digest:nativeValueDigest(command),command}
  let allowed = true
  const resolve=vi.fn(async (copy: typeof claim) => {
    copy.command.arguments.path='do-not-use.apk'
    return {...owner,files:allowed?owner.files:[]}
  })
  const authorize=createNativeResourceAuthorizer({resolve,verifyFile:async()=>{}})
  await authorize(claim,new AbortController().signal)
  expect(claim.command.arguments.path).toBe('input.apk')
  allowed=false
  await expect(authorize(claim,new AbortController().signal)).rejects.toThrow(/file/)
  expect(resolve).toHaveBeenCalledTimes(2)
})
it('classifies and authorizes all 34 pinned upstream tools under delegated workspace ownership without treating known tools as extensions', async () => {
  const source = readFileSync('apps/device-connector/node_modules/@mobilenext/mobile-mcp/lib/server.js','utf8')
  const names = [...source.matchAll(/(?:tool|server\.registerTool)\("(mobile_[a-z_]+)"/g)].map(match => match[1])
  expect(names).toHaveLength(34)
  const delegatedOwner = { ...owner, files: [], allowWorkspaceFiles: true }
  for (const name of names) {
    const args = { device:'ANDROID-A', path:'input.apk', saveTo:'screen.png', output:'capture.mp4', steps:[{name:'mobile_type_keys',arguments:{text:'test'}}] }
    expect(nativeCommandResources(name,args).some(resource=>resource.kind==='native-extension')).toBe(false)
    await expect(enforceNativeResources(scope, { name, arguments: args }, delegatedOwner, async () => {})).resolves.toBeUndefined()
  }
})
it('normalizes exact path identities while denying Windows namespace, ADS and trailing-dot aliases', () => {
  expect(nativeFileIdentity('./INPUT.apk','C:\\sandbox','win32')).toBe('c:\\sandbox\\input.apk')
  for(const input of ['C:input.apk','\\\\host\\share\\file.apk','\\\\?\\C:\\x.apk','C:\\x.apk:secret','C:\\sandbox\\x.','C:\\sandbox\\CON.apk','C:\\sandbox\\x\u0000.apk']) expect(()=>nativeFileIdentity(input,'C:\\sandbox','win32')).toThrow()
})
