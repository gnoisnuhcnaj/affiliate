import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import type { DeviceJobStore, VerifyReceipt } from './verify-job'
const receiptSchema = z.object({ version: z.literal(1), claimHash: z.string().regex(/^[0-9a-f]{64}$/), status: z.enum(['started', 'completed', 'acknowledged']), observation: z.discriminatedUnion('outcome', [z.object({ outcome: z.literal('observed'), observedUsername: z.string().min(1).max(100) }).strict(), z.object({ outcome: z.literal('needs_action') }).strict()]).optional() }).strict()
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

/** Pilot file store. Windows ACL/DPAPI and signed installer integration are still release gates. */
export class FileDeviceJobStore implements DeviceJobStore {
  constructor(private readonly root: string) {
    if (!path.isAbsolute(root)) throw new Error('Receipt directory harus absolut')
  }
  private async prepare() {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    const stat = await lstat(this.root)
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Receipt directory tidak aman')
  }
  async lockDevice(serial: string) {
    await this.prepare()
    const filename = path.join(this.root, `device-${digest(serial)}.lock`)
    const handle = await open(filename, 'wx', 0o600)
    try { await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() })); await handle.sync() }
    finally { await handle.close() }
    // A crash leaves the lock for operator reconciliation; PID absence alone never breaks it.
    return async () => { await unlink(filename) }
  }
  async read(jobId: string): Promise<VerifyReceipt | null> {
    await this.prepare()
    try {
      const filename = path.join(this.root, `job-${digest(jobId)}.json`)
      const stat = await lstat(filename)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192) throw new Error('Receipt tidak valid')
      const receipt = receiptSchema.parse(JSON.parse(await readFile(filename, 'utf8')))
      if (receipt.status !== 'started' && !receipt.observation) throw new Error('Receipt hasil belum lengkap')
      return receipt
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
  }
  async save(jobId: string, receipt: VerifyReceipt) {
    await this.prepare()
    const value = receiptSchema.parse(receipt)
    const target = path.join(this.root, `job-${digest(jobId)}.json`)
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`
    const handle = await open(temporary, 'wx', 0o600)
    try { await handle.writeFile(JSON.stringify(value)); await handle.sync() }
    finally { await handle.close() }
    try { await rename(temporary, target) }
    catch (error) { await unlink(temporary).catch(() => {}); throw error }
    // Directory sync durability is platform-dependent; Windows recovery must be tested on Windows.
  }
}
