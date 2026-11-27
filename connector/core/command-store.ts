import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
const schema = z.object({ version: z.literal(1), fingerprint: z.string().regex(/^[a-f0-9]{64}$/), status: z.enum(['started', 'foreground_verified', 'foreground_unverified', 'counter_verified', 'acknowledged']) }).strict()
export type CommandReceipt = z.infer<typeof schema>
export interface CommandStore {
  read(id: string): Promise<CommandReceipt | null>
  save(id: string, receipt: CommandReceipt): Promise<void>
}
/** Same parent ACL as device receipts; never contains tool inputs/results. */
export class FileCommandStore implements CommandStore {
  constructor(private readonly root: string) { if (!path.isAbsolute(root)) throw new Error('Absolute receipt root required') }
  private async filename(id: string) {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    const info = await lstat(this.root)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe receipt root')
    return path.join(this.root, `command-${createHash('sha256').update(id).digest('hex')}.json`)
  }
  async read(id: string) {
    const filename = await this.filename(id)
    try {
      const info = await lstat(filename)
      if (!info.isFile() || info.isSymbolicLink() || info.size > 1024) throw new Error('Invalid command receipt')
      return schema.parse(JSON.parse(await readFile(filename, 'utf8')))
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
  }
  async save(id: string, receipt: CommandReceipt) {
    const filename = await this.filename(id), temporary = `${filename}.${randomBytes(8).toString('hex')}.tmp`
    const handle = await open(temporary, 'wx', 0o600)
    try { await handle.writeFile(JSON.stringify(schema.parse(receipt))); await handle.sync() } finally { await handle.close() }
    await rename(temporary, filename)
  }
}
