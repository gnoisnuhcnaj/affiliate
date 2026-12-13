import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { reserveCreatorDriveChecks, withDriveProbeSlot } from '@/lib/creator-drive-limits'
import { validateVideoInspection, inspectImportedVideo } from '@/lib/video-inspection'

describe('Drive validation admission controls', () => {
  it('limits each Creator and resets at the next fixed minute', async () => {
    const db = await createTestDb()
    const now = 1_800_000_000_000
    expect(await reserveCreatorDriveChecks(db, 'a', 20, now)).toBe(true)
    expect(await reserveCreatorDriveChecks(db, 'a', 20, now)).toBe(true)
    expect(await reserveCreatorDriveChecks(db, 'a', 20, now)).toBe(true)
    expect(await reserveCreatorDriveChecks(db, 'a', 1, now)).toBe(false)
    expect(await reserveCreatorDriveChecks(db, 'b', 1, now)).toBe(true)
    expect(await reserveCreatorDriveChecks(db, 'a', 1, now + 60_000)).toBe(true)
  })
  it('rejects a fifth concurrent probe and releases slots after failures', async () => {
    let release: (() => void) | undefined
    const gate = new Promise<void>(resolve => { release = resolve })
    const running = Array.from({ length: 4 }, () => withDriveProbeSlot(() => gate))
    await expect(withDriveProbeSlot(async () => {})).rejects.toThrow(/sedang penuh/)
    release?.(); await Promise.all(running)
    await expect(withDriveProbeSlot(async () => { throw new Error('failed') })).rejects.toThrow('failed')
    await expect(withDriveProbeSlot(async () => true)).resolves.toBe(true)
  })
})

describe('bounded video structure validation', () => {
  const good = { format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '10.5' }, streams: [{ codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920 }, { codec_type: 'audio', codec_name: 'aac' }] }
  it('accepts H264/HEVC with AAC/MP3 and rejects unsupported codecs and invalid duration', () => {
    expect(() => validateVideoInspection(good)).not.toThrow()
    expect(() => validateVideoInspection({ ...good, streams: [{ ...good.streams[0], codec_name: 'hevc' }, good.streams[1]] })).not.toThrow()
    expect(() => validateVideoInspection({ ...good, streams: [{ ...good.streams[0], codec_name: 'vp9' }] })).toThrow()
    expect(() => validateVideoInspection({ ...good, format: { ...good.format, duration: 'NaN' } })).toThrow()
  })
  it('rejects a nonexistent local media file through the actual ffprobe process', async () => {
    await expect(inspectImportedVideo('/tmp/affiliate-nonexistent-video.mp4')).rejects.toThrow(/Struktur|ffprobe/)
  })
})
