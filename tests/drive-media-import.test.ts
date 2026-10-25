import { describe, expect, it } from 'vitest'
import { canonicalDriveFileUrl } from '@/lib/creator-space-types'
import { validateDriveDownloadUrl, mediaTypeFromHeader, isPublicDownloadAddress } from '@/lib/drive-media-import'
describe('bounded public Drive import', () => {
  it('rejects arbitrary hosts, credentials, private addresses and folder links', () => {
    expect(() => canonicalDriveFileUrl('https://drive.google.com/drive/folders/abc')).toThrow()
    expect(() => validateDriveDownloadUrl('http://drive.google.com/file')).toThrow()
    expect(() => validateDriveDownloadUrl('https://drive.google.com.evil.test/file')).toThrow()
    expect(() => validateDriveDownloadUrl('https://user:password@drive.google.com/file')).toThrow()
    expect(isPublicDownloadAddress('127.0.0.1')).toBe(false)
    expect(isPublicDownloadAddress('169.254.169.254')).toBe(false)
    expect(isPublicDownloadAddress('10.1.1.1')).toBe(false)
    for (const address of ['192.0.2.1', '198.51.100.1', '203.0.113.1', '192.88.99.1', '198.19.1.1', '::1', '::ffff:127.0.0.1']) expect(isPublicDownloadAddress(address)).toBe(false)
    expect(mediaTypeFromHeader(Buffer.from('<html>login</html>'))).toBeNull()
    expect(mediaTypeFromHeader(Buffer.from([0xff,0xd8,0xff,0xe0]))).toEqual({ mime: 'image/jpeg', extension: 'jpg', kind: 'photo' })
  })
})
