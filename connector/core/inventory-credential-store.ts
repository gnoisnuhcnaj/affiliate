import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { lstat, open, rename } from 'node:fs/promises'
import { z } from 'zod'

export const inventoryCredentialSchema = z.strictObject({
  version: z.literal(1),
  origin: z.string().url().refine(value => {
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === value && !url.username && !url.password
  }),
  bridgeId: z.string().regex(/^[A-Za-z0-9_-]{21}$/),
  token: z.string().regex(/^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/),
  autoResumeAdbHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  /** Only status-only installs are tied to one phone; every other install serves all of them. */
  selectedSerial: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/).optional(),
  adbExecutable: z.string().refine(value => path.win32.isAbsolute(value) && !value.startsWith('\\\\') && !path.win32.dirname(value).includes(';') && path.win32.basename(value).toLowerCase() === 'adb.exe'),
}).refine(value => value.token.startsWith(`wbridge_${value.bridgeId}_`), 'Inventory credential belongs to another bridge')
export type InventoryCredential = z.infer<typeof inventoryCredentialSchema>
interface HostEncryption {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
}

/** Host must establish private Windows ACLs before using this directory. The store never creates
 * that directory, silently resets unreadable credentials, or saves the one-use pairing code.
 */
export function createInventoryCredentialStore(root: string, encryption: HostEncryption) {
  if (!path.isAbsolute(root)) throw new Error('Absolute private inventory directory required')
  const filename = path.join(root, 'inventory-credential.dpapi')
  async function directory() {
    if (!encryption.isEncryptionAvailable()) throw new Error('Host encryption unavailable')
    const stat = await lstat(root)
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe inventory credential directory')
  }
  return {
    async load(): Promise<InventoryCredential | null> {
      await directory()
      let file
      try { file = await open(filename, 'r') }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
      try {
        const pathStat = await lstat(filename), stat = await file.stat()
        if (pathStat.isSymbolicLink() || !stat.isFile() || stat.size > 16_384 || stat.size < 1 || pathStat.ino !== stat.ino || pathStat.dev !== stat.dev) throw new Error('Unsafe inventory credential file')
        const bytes = await file.readFile()
        if (bytes.length > 16_384) throw new Error('Inventory credential exceeds budget')
        return inventoryCredentialSchema.parse(JSON.parse(encryption.decryptString(bytes)))
      } finally { await file.close() }
    },
    async save(input: InventoryCredential): Promise<void> {
      const record = inventoryCredentialSchema.parse(input)
      await directory()
      try {
        const previous = await lstat(filename)
        if (!previous.isFile() || previous.isSymbolicLink()) throw new Error('Unsafe existing inventory credential')
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      const bytes = encryption.encryptString(JSON.stringify(record))
      if (!bytes.length || bytes.length > 16_384) throw new Error('Invalid encrypted inventory credential')
      const temporary = `${filename}.${randomBytes(8).toString('hex')}.tmp`
      const file = await open(temporary, 'wx', 0o600)
      try { await file.writeFile(bytes); await file.sync() } finally { await file.close() }
      await rename(temporary, filename)
    },
  }
}
