import path from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, rm, writeFile, symlink } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { createInventoryCredentialStore } from '@/connector/core/inventory-credential-store'

const record = { version: 1 as const, origin: 'https://example.test', bridgeId: 'a'.repeat(21), token: `wbridge_${'a'.repeat(21)}_${'b'.repeat(43)}`, selectedSerial: 'ANDROID-A', adbExecutable: 'C:\\tools\\adb.exe' }
it('persists encrypted inventory binding across store recreation, not the one-use code or plaintext token', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'inventory-store-'))
  // Synthetic cipher proves storage plumbing only; actual encryption is Electron safeStorage/DPAPI.
  const crypto = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(Buffer.from(text).map(byte => byte ^ 127)), decryptString: (bytes: Buffer) => Buffer.from(bytes.map(byte => byte ^ 127)).toString('utf8') }
  try {
    const store = createInventoryCredentialStore(root, crypto)
    expect(await store.load()).toBeNull()
    await store.save(record)
    expect(await createInventoryCredentialStore(root, crypto).load()).toEqual(record)
    const bytes = await readFile(path.join(root, 'inventory-credential.dpapi'))
    expect(bytes.toString()).not.toContain(record.token)
    expect(bytes.toString()).not.toContain('wpair_')
    await expect(store.save({ ...record, token: record.token.replace('a'.repeat(21), 'z'.repeat(21)) })).rejects.toThrow()
    expect(await store.load()).toEqual(record)
  } finally { await rm(root, { recursive: true, force: true }) }
})
it('rejects corrupt, oversized and symlinked files without silently resetting them', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'inventory-unsafe-'))
  const crypto = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (bytes: Buffer) => bytes.toString('utf8') }
  const filename = path.join(root, 'inventory-credential.dpapi')
  try {
    const store = createInventoryCredentialStore(root, crypto)
    await writeFile(filename, 'not encrypted JSON')
    await expect(store.load()).rejects.toThrow()
    expect(await readFile(filename, 'utf8')).toBe('not encrypted JSON')
    await writeFile(filename, Buffer.alloc(16_385))
    await expect(store.load()).rejects.toThrow(/Unsafe/)
    await rm(filename)
    const target = path.join(root, 'other-file')
    await writeFile(target, JSON.stringify(record))
    await symlink(target, filename)
    await expect(store.load()).rejects.toThrow(/Unsafe/)
    await expect(store.save(record)).rejects.toThrow(/Unsafe/)
    expect(JSON.parse(await readFile(target, 'utf8'))).toEqual(record)
  } finally { await rm(root, { recursive: true, force: true }) }
})
it('validates the saved server, device and local ADB path before writing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'inventory-binding-'))
  const crypto = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (bytes: Buffer) => bytes.toString('utf8') }
  try {
    const store = createInventoryCredentialStore(root, crypto)
    for (const origin of ['http://example.test', 'https://example.test/path', 'https://example.test/']) await expect(store.save({ ...record, origin })).rejects.toThrow()
    for (const adbExecutable of ['adb.exe', '\\\\host\\tools\\adb.exe', 'C:\\tools;other\\adb.exe', 'C:\\tools\\other.exe']) await expect(store.save({ ...record, adbExecutable })).rejects.toThrow()
    await expect(store.save({ ...record, selectedSerial: '' })).rejects.toThrow()
    expect(await store.load()).toBeNull()
  } finally { await rm(root, { recursive: true, force: true }) }
})
it('fails closed when encryption is unavailable instead of writing plaintext', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'inventory-no-cipher-'))
  try {
    const store = createInventoryCredentialStore(root, { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' })
    await expect(store.save(record)).rejects.toThrow(/encryption/)
    await expect(store.load()).rejects.toThrow(/encryption/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
