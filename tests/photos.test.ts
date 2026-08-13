import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  deletePhotoFile,
  MAX_PHOTO_BYTES,
  photoAbsPath,
  safePhotoFilename,
  savePhoto,
  validatePhoto,
} from '@/lib/photos'

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'photos-test-'))
}

describe('validatePhoto', () => {
  it('accepts jpg, png, webp under the size limit', () => {
    expect(validatePhoto('image/jpeg', 1024)).toBeNull()
    expect(validatePhoto('image/png', 1024)).toBeNull()
    expect(validatePhoto('image/webp', 1024)).toBeNull()
  })

  it('rejects other content types', () => {
    expect(validatePhoto('image/gif', 1024)).toMatch(/Format/)
  })

  it('rejects files over 10MB', () => {
    expect(validatePhoto('image/png', MAX_PHOTO_BYTES + 1)).toMatch(/10MB/)
  })
})

describe('safePhotoFilename', () => {
  it('accepts plain filenames', () => {
    expect(safePhotoFilename('abc123.jpg')).toBe(true)
  })

  it('rejects traversal and separators', () => {
    expect(safePhotoFilename('../x.jpg')).toBe(false)
    expect(safePhotoFilename('a/b.jpg')).toBe(false)
    expect(safePhotoFilename('..')).toBe(false)
  })
})

describe('savePhoto / deletePhotoFile', () => {
  it('saves a buffer to the given dir and deletes it again', () => {
    const dir = tmpDir()
    const filename = savePhoto(new Uint8Array([1, 2, 3]), 'image/png', dir)
    expect(filename.endsWith('.png')).toBe(true)
    expect(fs.existsSync(photoAbsPath(filename, dir))).toBe(true)

    deletePhotoFile(filename, dir)
    expect(fs.existsSync(photoAbsPath(filename, dir))).toBe(false)
  })

  it('maps image/jpeg to .jpg extension', () => {
    const dir = tmpDir()
    const filename = savePhoto(new Uint8Array([1]), 'image/jpeg', dir)
    expect(filename.endsWith('.jpg')).toBe(true)
  })
})
