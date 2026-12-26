import 'server-only'
import { WorkspaceInputError } from './workspaces/errors'

const MAX_FAILURE_SCREENSHOT_BYTES = 5 * 1024 * 1024
const PRIVATE_MOBILE_SCREENSHOT_PREFIX = 'private/mobile-screenshots/'

export function privateMobileScreenshotObjectKey(
  uniqueId: string,
  extension: 'png' | 'jpg' | 'webp',
): string {
  if (!/^[A-Za-z0-9_-]+$/.test(uniqueId)) {
    throw new WorkspaceInputError('Identitas screenshot HP tidak valid')
  }
  return `${PRIVATE_MOBILE_SCREENSHOT_PREFIX}${uniqueId}.${extension}`
}

export interface DecodedFailureScreenshot {
  bytes: Uint8Array
  ext: 'png' | 'jpg' | 'webp'
  contentType: 'image/png' | 'image/jpeg' | 'image/webp'
}

export function decodeFailureScreenshot(base64: string): DecodedFailureScreenshot {
  const cleaned = base64.trim().replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '')
  if (!cleaned || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    throw new WorkspaceInputError('Screenshot kegagalan HP tidak valid atau melebihi batas 5 MB')
  }
  const bytes = Buffer.from(cleaned, 'base64')
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FAILURE_SCREENSHOT_BYTES) {
    throw new WorkspaceInputError('Screenshot kegagalan HP tidak valid atau melebihi batas 5 MB')
  }
  const isPng =
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  if (isPng) return { bytes, ext: 'png', contentType: 'image/png' }
  const isJpeg = bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (isJpeg) return { bytes, ext: 'jpg', contentType: 'image/jpeg' }
  const isWebp =
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  if (isWebp) return { bytes, ext: 'webp', contentType: 'image/webp' }
  throw new WorkspaceInputError('Screenshot kegagalan HP harus berupa PNG, JPEG, atau WebP')
}
