/**
 * Cross-process guard for the local PGlite data directory.
 *
 * The `globalThis` singleton in db/index.ts prevents two *instances* inside one
 * process. It cannot stop two *processes* — and two processes opening the same
 * PGlite data dir is the documented corruption trigger. See
 * .scratch/dev-stale-render/pglite-corruption-forensik.md: 13 corruptions in
 * 8 days, several traceable to concurrent opens.
 *
 * The lock is advisory: it records the owning PID, and a stale lock left by a
 * killed process is detected by checking whether that PID is still alive.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export interface LockHolder {
  pid: number
  /** What the owner is doing — surfaced in the error message. */
  purpose: string
  startedAt: string
}

export interface LockResult {
  acquired: boolean
  /** Set when the lock is held by a LIVE process. */
  holder?: LockHolder
  lockPath: string
}

function lockPathFor(dataDir: string): string {
  return path.join(dataDir, '.pglite.lock')
}

/**
 * Is `pid` still running?
 *
 * `kill(pid, 0)` only proves the entry exists — a process that has exited but
 * not yet been reaped (a zombie) still reports as alive. That window is real:
 * restarting the dev server right after a kill would otherwise hit a stale
 * lock and refuse to start. On macOS we read the process state and treat `Z`
 * as dead; elsewhere we fall back to existence alone.
 */
function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    // EPERM: the process exists but belongs to another user — still alive.
    return code === 'EPERM'
  }

  if (process.platform === 'darwin' || process.platform === 'linux') {
    try {
      const out = execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const stat = out.trim()
      // 'Z' = zombie (exited, awaiting reap); 'X'/'x' = dead (macOS).
      if (stat && /^[ZzxX]/.test(stat)) return false
    } catch {
      // ps unavailable or the pid vanished between the two probes — either
      // way, treat it as gone rather than blocking startup on a stale lock.
      return false
    }
  }
  return true
}

function readHolder(lockPath: string): LockHolder | undefined {
  try {
    const raw = fs.readFileSync(lockPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<LockHolder>
    if (typeof parsed.pid !== 'number') return undefined
    return {
      pid: parsed.pid,
      purpose: typeof parsed.purpose === 'string' ? parsed.purpose : 'tidak diketahui',
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : 'tidak diketahui',
    }
  } catch {
    // Unreadable or malformed — treated as no holder.
    return undefined
  }
}

/**
 * Acquire the advisory lock for `dataDir`. Returns `acquired: false` with the
 * live holder when another process owns it — callers must then abort rather
 * than open PGlite, because a concurrent open can corrupt the directory.
 */
export function acquireDbLock(dataDir: string, purpose: string): LockResult {
  const lockPath = lockPathFor(dataDir)
  fs.mkdirSync(dataDir, { recursive: true })

  const existing = readHolder(lockPath)
  if (existing && isPidAlive(existing.pid) && existing.pid !== process.pid) {
    return { acquired: false, holder: existing, lockPath }
  }

  // Stale lock (owner died) or no lock — claim it. Write to a temp file then
  // rename so a crash mid-write cannot leave a truncated lock behind.
  const holder: LockHolder = {
    pid: process.pid,
    purpose,
    startedAt: new Date().toISOString(),
  }
  const tmp = `${lockPath}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(holder), 'utf8')
    fs.renameSync(tmp, lockPath)
  } catch (err) {
    fs.rmSync(tmp, { force: true })
    throw err
  }
  return { acquired: true, lockPath }
}

/**
 * Release the lock — but ONLY if this process still owns it. A lock reclaimed
 * by a later process must never be deleted by its predecessor.
 */
export function releaseDbLock(dataDir: string): void {
  const lockPath = lockPathFor(dataDir)
  const holder = readHolder(lockPath)
  if (!holder || holder.pid !== process.pid) return
  fs.rmSync(lockPath, { force: true })
}

/** Human-readable message for a refused open. */
export function lockConflictMessage(result: LockResult, dataDir: string): string {
  const holder = result.holder
  if (!holder) return `Data dir ${dataDir} terkunci.`
  return [
    `Database lokal ${dataDir} sedang dipakai proses lain (PID ${holder.pid} — ${holder.purpose}, mulai ${holder.startedAt}).`,
    'Dua proses yang membuka data dir PGlite bersamaan adalah pemicu korupsi yang terdokumentasi.',
    'Matikan proses itu dulu (Ctrl+C, bukan kill -9), lalu ulangi.',
  ].join(' ')
}
