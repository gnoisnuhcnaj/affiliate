import { describe, expect, it } from 'vitest'
import { summarizeDatabaseUrl } from '@/db'

describe('summarizeDatabaseUrl', () => {
  it('menyertakan host dan port agar kegagalan koneksi bisa dilacak', () => {
    expect(summarizeDatabaseUrl('postgresql://postgres:pw@db:5432/postgres')).toBe(
      'postgresql://db:5432/postgres',
    )
  })

  it('memakai port default bila tidak tertulis', () => {
    expect(summarizeDatabaseUrl('postgresql://user:pw@db/postgres')).toBe('postgresql://db:5432/postgres')
  })

  it('TIDAK pernah menyertakan kredensial — log bukan tempat yang aman', () => {
    const summary = summarizeDatabaseUrl('postgresql://postgres:rahasia123@db:5432/postgres')
    expect(summary).not.toContain('rahasia123')
    expect(summary).not.toContain('postgres:')
  })

  it('menangani URL tanpa kredensial', () => {
    expect(summarizeDatabaseUrl('postgresql://localhost:5432/affiliate')).toBe(
      'postgresql://localhost:5432/affiliate',
    )
  })

  it('melaporkan env yang tidak di-set', () => {
    expect(summarizeDatabaseUrl(undefined)).toMatch(/tidak di-set/)
  })

  it('melaporkan URL yang tidak valid, bukan melempar error', () => {
    // getDb() memanggil ini di dalam blok catch — ia tidak boleh melempar.
    expect(() => summarizeDatabaseUrl('bukan-url')).not.toThrow()
    expect(summarizeDatabaseUrl('bukan-url')).toMatch(/tidak valid/)
  })
})
