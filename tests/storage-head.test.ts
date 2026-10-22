import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { probeStorageObject } from '@/lib/r2'

const sdk = vi.hoisted(() => ({ send: vi.fn(), destroy: vi.fn(), construct: vi.fn() }))
vi.mock('@aws-sdk/client-s3', async (original) => {
  const actual = await original<typeof import('@aws-sdk/client-s3')>()
  return { ...actual, S3Client: class { constructor(config: unknown) { sdk.construct(config) } send = sdk.send; destroy = sdk.destroy } }
})

beforeEach(() => {
  vi.stubEnv('S3_ENDPOINT', 'https://example.r2.cloudflarestorage.com')
  vi.stubEnv('S3_ACCESS_KEY_ID', 'test-access')
  vi.stubEnv('S3_SECRET_ACCESS_KEY', 'test-secret')
  vi.stubEnv('S3_BUCKET', 'test-bucket')
  vi.stubEnv('S3_PUBLIC_URL', '')
  vi.stubEnv('S3_FORCE_PATH_STYLE', '')
})
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks() })

describe('S3 HEAD object verification', () => {
  it('uses native credentials and explicit path-style booleans', async () => {
    sdk.send.mockResolvedValue({ ContentLength: 10 })
    vi.stubEnv('S3_ACCESS_KEY', 'obsolete-access')
    vi.stubEnv('S3_SECRET_KEY', 'obsolete-secret')
    for (const value of ['', 'false', 'true']) {
      vi.stubEnv('S3_FORCE_PATH_STYLE', value)
      await probeStorageObject('photo.jpg')
      expect(sdk.construct).toHaveBeenLastCalledWith(expect.objectContaining({ credentials: { accessKeyId: 'test-access', secretAccessKey: 'test-secret' }, forcePathStyle: value === 'true' }))
    }
  })

  it('does not fall back to legacy or AWS credentials', async () => {
    vi.stubEnv('S3_ACCESS_KEY_ID', '')
    vi.stubEnv('S3_SECRET_ACCESS_KEY', '')
    vi.stubEnv('S3_ACCESS_KEY', 'obsolete-access')
    vi.stubEnv('S3_SECRET_KEY', 'obsolete-secret')
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'obsolete-aws-access')
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'obsolete-aws-secret')
    expect(await probeStorageObject('photo.jpg')).toMatchObject({ status: 'unverified', reason: 'not_configured' })
    expect(sdk.send).not.toHaveBeenCalled()
  })

  it('rejects invalid path-style configuration without exposing its value', async () => {
    vi.stubEnv('S3_FORCE_PATH_STYLE', 'invalid-sensitive-value')
    await expect(probeStorageObject('photo.jpg')).rejects.toThrow('S3_FORCE_PATH_STYLE harus true atau false')
    expect(sdk.send).not.toHaveBeenCalled()
  })

  it('uses HEAD without requiring a public URL or downloading bytes', async () => {
    sdk.send.mockResolvedValue({ ContentLength: 10, ContentType: 'image/jpeg' })
    expect(await probeStorageObject('photo.jpg')).toMatchObject({ status: 'available' })
    expect(sdk.send.mock.calls[0]?.[0].constructor.name).toBe('HeadObjectCommand')
    expect(sdk.send.mock.calls[0]?.[0].input).toEqual({ Bucket: 'test-bucket', Key: 'photo.jpg' })
  })

  it('classifies object absence separately from missing bucket and access failures', async () => {
    sdk.send.mockRejectedValue({ name: 'NotFound', $metadata: { httpStatusCode: 404 } })
    expect(await probeStorageObject('photo.jpg')).toMatchObject({ status: 'missing' })
    sdk.send.mockRejectedValue({ name: 'NoSuchBucket', $metadata: { httpStatusCode: 404 } })
    expect(await probeStorageObject('photo.jpg')).toMatchObject({ status: 'unverified' })
    sdk.send.mockRejectedValue({ name: 'AccessDenied', $metadata: { httpStatusCode: 403 } })
    expect(await probeStorageObject('photo.jpg')).toMatchObject({ status: 'unverified', reason: 'access_denied' })
  })

  it('does not turn network errors or missing configuration into missing files', async () => {
    sdk.send.mockRejectedValue(new Error('private endpoint detail'))
    const result = await probeStorageObject('photo.jpg')
    expect(result.status).toBe('unverified')
    expect(JSON.stringify(result)).not.toContain('private endpoint detail')
    vi.stubEnv('S3_BUCKET', '')
    sdk.send.mockClear()
    expect(await probeStorageObject('photo.jpg')).toMatchObject({ status: 'unverified', reason: 'not_configured' })
    expect(sdk.send).not.toHaveBeenCalled()
  })
})
