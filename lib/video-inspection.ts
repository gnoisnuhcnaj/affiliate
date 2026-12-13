import 'server-only'
import { execFile } from 'node:child_process'

const runtime = globalThis as unknown as { activeVideoInspections?: number }

/** Inspect only local downloaded files, with network protocols disabled and bounded process time. */
export async function inspectImportedVideo(filename: string): Promise<void> {
  if ((runtime.activeVideoInspections ?? 0) >= 2) throw new Error('Pemeriksaan video sedang penuh; coba Add to Library lagi setelah proses lain selesai.')
  runtime.activeVideoInspections = (runtime.activeVideoInspections ?? 0) + 1
  try { await runVideoInspection(filename) }
  finally { runtime.activeVideoInspections = (runtime.activeVideoInspections ?? 1) - 1 }
}

const ALLOWED_VIDEO_CODECS = new Set(['h264', 'hevc'])

function runVideoInspection(filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-max_alloc', '67108864', '-threads', '1', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name,width,height', '-of', 'json', '-i', filename], { timeout: 15_000, killSignal: 'SIGKILL', maxBuffer: 256 * 1024, encoding: 'utf8', windowsHide: true }, (error, stdout) => {
      if (error) { reject(new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Pemeriksaan video belum tersedia: ffprobe perlu dipasang di server.' : 'Struktur video tidak dapat diverifikasi atau pemeriksaan melewati batas waktu.')); return }
      try { validateVideoInspection(JSON.parse(stdout)); resolve() }
      catch { reject(new Error('Video harus MP4/MOV dengan codec H.264/HEVC, audio AAC/MP3, dan durasi serta dimensi valid.')) }
    })
  })
}

export function validateVideoInspection(value: unknown): void {
  if (!value || typeof value !== 'object') throw new Error('Invalid probe')
  const data = value as { format?: { format_name?: unknown; duration?: unknown }; streams?: Array<{ codec_type?: unknown; codec_name?: unknown; width?: unknown; height?: unknown }> }
  if (typeof data.format?.format_name !== 'string' || !data.format.format_name.split(',').some(name => name === 'mp4' || name === 'mov') || !Number.isFinite(Number(data.format.duration)) || Number(data.format.duration) <= 0 || !Array.isArray(data.streams)) throw new Error('Invalid structure')
  const videos = data.streams.filter(stream => stream.codec_type === 'video')
  if (videos.length !== 1 || !ALLOWED_VIDEO_CODECS.has(String(videos[0].codec_name ?? '')) || !Number.isSafeInteger(videos[0].width) || !Number.isSafeInteger(videos[0].height) || Number(videos[0].width) <= 0 || Number(videos[0].height) <= 0) throw new Error('Unsupported video')
  if (data.streams.some(stream => stream.codec_type === 'audio' && stream.codec_name !== 'aac' && stream.codec_name !== 'mp3')) throw new Error('Unsupported audio')
}
