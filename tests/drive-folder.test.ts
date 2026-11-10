import { describe, expect, it } from 'vitest'
import { canonicalDriveSourceUrl, driveFolderId, orderDriveFolderMedia } from '@/lib/drive-folder'

const folder = 'https://drive.google.com/drive/folders/FOLDER_ID_001?usp=sharing'
const files = [
  { id: 'VIDEO_ID_002', name: '02-demo.mp4', mimeType: 'video/mp4' },
  { id: 'PHOTO_ID_001', name: '01-.jpg', mimeType: 'image/jpeg' },
  { id: 'PHOTO_ID_003', name: '03-bebas.png', mimeType: 'image/png' },
]
describe('Drive carousel folder rules', () => {
  it('recognizes folder links without weakening single-file URL validation', () => {
    expect(driveFolderId(folder)).toBe('FOLDER_ID_001')
    expect(canonicalDriveSourceUrl(folder)).toBe('https://drive.google.com/drive/folders/FOLDER_ID_001')
    expect(canonicalDriveSourceUrl('drive.google.com/file/d/FILE_ID_001/view?usp=sharing')).toBe('https://drive.google.com/file/d/FILE_ID_001/view')
    for (const url of ['http://drive.google.com/drive/folders/FOLDER_ID_001', 'https://drive.google.com.evil.test/drive/folders/FOLDER_ID_001', 'https://user@drive.google.com/drive/folders/FOLDER_ID_001']) {
      expect(() => canonicalDriveSourceUrl(url)).toThrow()
    }
  })
  it('keeps mixed images and videos in numeric order and permits any suffix', () => {
    expect(orderDriveFolderMedia(files).map(file => file.name)).toEqual(['01-.jpg', '02-demo.mp4', '03-bebas.png'])
  })
  it.each(['1-demo.mp4', '001-demo.mp4', '02_demo.mp4', 'demo-02.mp4', ' 02-demo.mp4', '00-demo.mp4'])('rejects invalid filename %s', name => {
    expect(() => orderDriveFolderMedia([files[1], { ...files[0], name }])).toThrow(/penamaan|awalan/i)
  })
  it('rejects missing and duplicate numbers rather than guessing order', () => {
    expect(() => orderDriveFolderMedia([files[1], files[2]])).toThrow(/02/)
    expect(() => orderDriveFolderMedia([files[1], files[0], { ...files[2], name: '02-lain.png' }])).toThrow(/duplikat.*02|02.*duplikat/i)
  })
  it('ignores non-media and subfolders but requires at least two supported media', () => {
    const extra = [{ id: 'DOC_ID_001', name: 'catatan.pdf', mimeType: 'application/pdf' }, { id: 'SUB_ID_001', name: 'folder lain', mimeType: 'application/vnd.google-apps.folder' }]
    expect(orderDriveFolderMedia([...files, ...extra])).toHaveLength(3)
    expect(() => orderDriveFolderMedia([files[1], ...extra])).toThrow(/minimal 2/i)
    expect(() => orderDriveFolderMedia([])).toThrow(/minimal 2/i)
  })
  it('rejects unsupported image/video formats instead of silently dropping a slide', () => {
    expect(() => orderDriveFolderMedia([...files, { id: 'GIF_ID_001', name: '04-animation.gif', mimeType: 'image/gif' }])).toThrow(/tidak didukung/)
  })
})
