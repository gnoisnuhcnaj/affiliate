/**
 * Reset the local PGlite database after corruption.
 *
 * Refuses to move anything while another process still holds the lock — that
 * process would keep writing to a directory we are about to rename, which is
 * itself a corruption trigger. Stop the dev server first (Ctrl+C, not kill -9).
 *
 * Usage: pnpm tsx scripts/reset-local-db.ts
 *
 * The corrupt directory is MOVED to data/pg.corrupt-<timestamp>, never deleted,
 * so nothing is lost if the reset turns out to be the wrong call.
 */

import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.join(process.cwd(), 'data')
const PG_DIR = path.join(DATA_DIR, 'pg')
const LOCK_PATH = path.join(PG_DIR, '.pglite.lock')

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function liveLockHolder(): { pid: number; purpose: string } | undefined {
  if (!fs.existsSync(LOCK_PATH)) return undefined
  try {
    const parsed = JSON.parse(fs.readFileSync(LOCK_PATH, 'utf8')) as { pid?: number; purpose?: string }
    if (typeof parsed.pid !== 'number') return undefined
    return isPidAlive(parsed.pid) ? { pid: parsed.pid, purpose: parsed.purpose ?? '?' } : undefined
  } catch {
    return undefined
  }
}

function main(): void {
  if (!fs.existsSync(PG_DIR)) {
    console.log(`Tidak ada ${PG_DIR} — tidak ada yang perlu direset.`)
    return
  }

  const holder = liveLockHolder()
  if (holder) {
    console.error(
      [
        `Masih ada proses yang memegang database (PID ${holder.pid} — ${holder.purpose}).`,
        'Memindah direktori sekarang akan membuat proses itu menulis ke lokasi yang sudah dipindah.',
        'Matikan dulu dengan Ctrl+C (bukan kill -9), lalu jalankan ulang.',
      ].join('\n'),
    )
    process.exit(1)
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const target = path.join(DATA_DIR, `pg.corrupt-${stamp}`)
  if (fs.existsSync(target)) {
    console.error(`Target ${target} sudah ada — tidak menimpa apa pun.`)
    process.exit(1)
  }

  fs.renameSync(PG_DIR, target)
  console.log(`Dipindah: data/pg → ${path.relative(process.cwd(), target)}`)
  console.log('Start dev server; auto-migrate akan membuat ulang skema kosong.')
}

main()
