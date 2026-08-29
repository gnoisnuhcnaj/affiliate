import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { acquireDbLock, releaseDbLock } from '@/lib/db-lock'

/**
 * The guard that prevents two processes from opening one PGlite data dir — the
 * documented corruption trigger (13 corruptions in 8 days; see
 * .scratch/dev-stale-render/pglite-corruption-forensik.md).
 */

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-lock-'))
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('acquireDbLock', () => {
  it('acquires when nothing holds the lock', () => {
    const res = acquireDbLock(tmpDir, 'test')
    expect(res.acquired).toBe(true)
    expect(fs.existsSync(res.lockPath)).toBe(true)
  })

  it('records the owning pid and purpose', () => {
    acquireDbLock(tmpDir, 'dev server')
    const holder = JSON.parse(fs.readFileSync(path.join(tmpDir, '.pglite.lock'), 'utf8'))
    expect(holder.pid).toBe(process.pid)
    expect(holder.purpose).toBe('dev server')
  })

  it('re-claims a lock left by a dead process', () => {
    // Simulate a killed owner: a PID that almost certainly does not exist.
    fs.writeFileSync(
      path.join(tmpDir, '.pglite.lock'),
      JSON.stringify({ pid: 999_999, purpose: 'mati', startedAt: 'x' }),
    )
    const res = acquireDbLock(tmpDir, 'pengganti')
    expect(res.acquired).toBe(true)
  })

  it('re-claims a malformed lock file instead of wedging', () => {
    fs.writeFileSync(path.join(tmpDir, '.pglite.lock'), 'bukan-json{')
    expect(acquireDbLock(tmpDir, 'pengganti').acquired).toBe(true)
  })

  it('creates the data dir when missing', () => {
    const nested = path.join(tmpDir, 'belum-ada')
    expect(acquireDbLock(nested, 'test').acquired).toBe(true)
    expect(fs.existsSync(nested)).toBe(true)
  })
})

describe('cross-process refusal', () => {
  /**
   * A child process that stays alive until stopped — a genuinely live foreign
   * PID, so the refusal path is exercised for real rather than forged.
   *
   * `stop()` waits for the exit: a kill is asynchronous, and checking the lock
   * before the kernel has reaped the process would see a PID that is still
   * momentarily alive.
   */
  function spawnLiveChild(): {
    pid: number
    /** Kill and wait for the process to be reaped. */
    stop: () => Promise<void>
    /** Kill without waiting — leaves the zombie window open. */
    kill: () => void
  } {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
    if (typeof child.pid !== 'number') throw new Error('child process failed to start')
    return {
      pid: child.pid,
      stop: () =>
        new Promise<void>((resolve) => {
          child.on('exit', () => resolve())
          child.kill('SIGKILL')
        }),
      kill: () => void child.kill('SIGKILL'),
    }
  }

  it('refuses when the owner is a LIVE other process', async () => {
    const child = spawnLiveChild()
    try {
      fs.writeFileSync(
        path.join(tmpDir, '.pglite.lock'),
        JSON.stringify({ pid: child.pid, purpose: 'dev server', startedAt: 'x' }),
      )
      const res = acquireDbLock(tmpDir, 'build')
      expect(res.acquired).toBe(false)
      expect(res.holder?.pid).toBe(child.pid)
    } finally {
      await child.stop()
    }
  })

  it('reports the holder on refusal so the message can name it', async () => {
    const child = spawnLiveChild()
    try {
      fs.writeFileSync(
        path.join(tmpDir, '.pglite.lock'),
        JSON.stringify({ pid: child.pid, purpose: 'dev server', startedAt: 'hari-ini' }),
      )
      const res = acquireDbLock(tmpDir, 'build')
      expect(res.acquired).toBe(false)
      expect(res.holder?.purpose).toBe('dev server')
      expect(res.holder?.startedAt).toBe('hari-ini')
    } finally {
      await child.stop()
    }
  })

  it('allows re-claim once the owning process has exited', async () => {
    const child = spawnLiveChild()
    fs.writeFileSync(
      path.join(tmpDir, '.pglite.lock'),
      JSON.stringify({ pid: child.pid, purpose: 'dev server', startedAt: 'x' }),
    )
    await child.stop()
    expect(acquireDbLock(tmpDir, 'build').acquired).toBe(true)
  })

  it('does not block on a zombie owner — fast restart after a kill must work', async () => {
    // A killed-but-unreaped process still answers kill(pid, 0). Restarting the
    // dev server right after a kill must not be refused by that ghost.
    const child = spawnLiveChild()
    const pid = child.pid
    fs.writeFileSync(
      path.join(tmpDir, '.pglite.lock'),
      JSON.stringify({ pid, purpose: 'dev server', startedAt: 'x' }),
    )
    child.kill()
    // Intentionally NOT awaiting the exit — this is the zombie window.
    expect(acquireDbLock(tmpDir, 'restart cepat').acquired).toBe(true)
    await child.stop()
  })
})

describe('releaseDbLock', () => {
  it('removes a lock owned by this process', () => {
    const { lockPath } = acquireDbLock(tmpDir, 'test')
    releaseDbLock(tmpDir)
    expect(fs.existsSync(lockPath)).toBe(false)
  })

  it('never deletes a lock owned by another process', () => {
    const otherPid = process.ppid
    const lockPath = path.join(tmpDir, '.pglite.lock')
    fs.writeFileSync(lockPath, JSON.stringify({ pid: otherPid, purpose: 'dev server', startedAt: 'x' }))
    releaseDbLock(tmpDir)
    expect(fs.existsSync(lockPath)).toBe(true)
  })

  it('is safe when no lock exists', () => {
    expect(() => releaseDbLock(tmpDir)).not.toThrow()
  })
})
