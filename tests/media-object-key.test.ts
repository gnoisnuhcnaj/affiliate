import { describe, expect, it } from 'vitest'
import { encodedMediaKey, finalContentObjectKey, finalProductObjectKey, safeMediaObjectKey, stagedObjectKey } from '@/lib/media-object-key'

describe('foldered media keys', () => {
  it('groups mixed media under the Content code with code-prefixed filenames', () => {
    expect(finalContentObjectKey('002-C', 1, 'abc', 'jpg')).toBe('contents/002-C/002-C_01_abc.jpg')
    expect(finalContentObjectKey('002-C', 2, 'def', 'mp4')).toBe('contents/002-C/002-C_02_def.mp4')
    expect(finalProductObjectKey('product1', 1, 'abc', 'jpg')).toBe('products/product1/product1_01_abc.jpg')
    expect(stagedObjectKey('attempt', 'abc', 'mp4')).toBe('staging/attempt/abc.mp4')
  })
  it('accepts legacy and recognized prefixes but rejects traversal and encoded delimiters', () => {
    for (const key of ['legacy.jpg', 'contents/002-C/002-C_01_abc.jpg', 'staging/attempt/abc.mp4', 'agent/screenshots/abc.png']) expect(safeMediaObjectKey(key)).toBe(true)
    for (const key of ['../x.jpg', 'a/b.jpg', 'contents/../x.jpg', 'contents//x.jpg', 'contents/002-C/%2e%2e', 'staging/a/x%252f.jpg', 'staging/a/x\\y.jpg', '/legacy.jpg']) expect(safeMediaObjectKey(key)).toBe(false)
    expect(encodedMediaKey('contents/002-C/002-C_01_abc.jpg')).toBe('contents/002-C/002-C_01_abc.jpg')
  })
})
