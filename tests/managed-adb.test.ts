import { mkdtemp, readdir, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cachedAdb, installAdb } from '../apps/device-connector/managed-adb.mjs'
let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'adb-setup-test-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
it('rejects substituted archives before extraction and leaves no partial install', async () => {
  const send = vi.fn(async () => new Response('wrong archive'))
  await expect(installAdb(root, send)).rejects.toThrow('checksum')
  expect(send).toHaveBeenCalledWith('https://dl.google.com/android/repository/platform-tools_r37.0.3-win.zip', expect.objectContaining({redirect:'error'}))
  expect(await readdir(root)).toEqual([])
})
it('does not silently replace or execute a damaged managed cache', async () => {
  const dir = path.join(root,'google-platform-tools-37.0.3'); await mkdir(dir)
  for (const name of ['adb.exe','AdbWinApi.dll','AdbWinUsbApi.dll','NOTICE.txt']) await writeFile(path.join(dir,name),'changed')
  const send = vi.fn()
  await expect(installAdb(root,send)).rejects.toThrow('integrity')
  expect(send).not.toHaveBeenCalled()
})
it('handles offline first setup without creating a usable installation', async () => {
  await expect(installAdb(root,vi.fn(async () => { throw new Error('offline') }))).rejects.toThrow('offline')
  expect(await cachedAdb(root)).toBeNull()
  expect(await readdir(root)).toEqual([])
})
