import { parseCreatorSpaceMediaSnapshot, type CreatorSpaceMediaSnapshot } from './creator-space-types'

export interface ImportProgress { stage: 'downloading' | 'validating' | 'uploading' | 'confirming'; loadedBytes?: number; totalBytes?: number }
export interface CreatorSpaceSnapshotReadyMedia { name: string; kind: 'photo' | 'video'; url: string }
export interface CreatorSpaceSnapshotImport {
  format: 'creator-space-snapshot-import-v1'
  revision: number
  sourceRevisionId: string
  creatorProfileId: string
  mediaSnapshot: CreatorSpaceMediaSnapshot
  sourceSnapshot?: CreatorSpaceMediaSnapshot
}
export function creatorSpaceSnapshotImport(value: unknown): CreatorSpaceSnapshotImport | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const mediaSnapshot = parseCreatorSpaceMediaSnapshot(row.mediaSnapshot)
  if (row.format !== 'creator-space-snapshot-import-v1' || !Number.isInteger(row.revision) || typeof row.sourceRevisionId !== 'string' || typeof row.creatorProfileId !== 'string' || !mediaSnapshot) return null
  const sourceSnapshot = row.sourceSnapshot === undefined ? undefined : parseCreatorSpaceMediaSnapshot(row.sourceSnapshot)
  if (row.sourceSnapshot !== undefined && (!sourceSnapshot || sourceSnapshot.format !== 'creator-space-links-v1')) return null
  return { format: 'creator-space-snapshot-import-v1', revision: row.revision as number, sourceRevisionId: row.sourceRevisionId, creatorProfileId: row.creatorProfileId, mediaSnapshot, ...(sourceSnapshot ? { sourceSnapshot } : {}) }
}

export const IMPORT_PROGRESS_LABELS = { downloading: 'Mengunduh dari Google Drive…', validating: 'Memeriksa media…', uploading: 'Mengunggah ke Cloudflare…', confirming: 'Mengonfirmasi hasil upload…' } as const
export type CreatorSpaceMediaStatus =
  | { status: 'idle' }
  | { status: 'importing' | 'failed' | 'unknown' | 'stale'; attemptId: string; error?: string; progress?: ImportProgress | null }
  | { status: 'ready'; attemptId: string; kind: 'photo' | 'video'; previewUrl: string; media?: CreatorSpaceSnapshotReadyMedia[] }
  | { status: 'completed'; contentId: string }

/** Reconcile responses only within one source revision; terminal success cannot regress. */
export function reconcileImportStatus(current: CreatorSpaceMediaStatus, incoming: CreatorSpaceMediaStatus): CreatorSpaceMediaStatus {
  if (current.status === 'completed') return current
  if (incoming.status === 'completed' || incoming.status === 'stale') return incoming
  if (current.status === 'ready' && incoming.status !== 'ready') return current
  return incoming
}

export interface StagedMediaSnapshot {
  format: 'staged-media-v1'
  revision: number
  sourceRevisionId: string
  creatorId: string
  media?: { kind: 'photo' | 'video'; mime: string; extension: string; size: number }
}

export function stagedMediaSnapshot(value: unknown): StagedMediaSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (row.format !== 'staged-media-v1' || !Number.isInteger(row.revision) || typeof row.sourceRevisionId !== 'string' || typeof row.creatorId !== 'string') return null
  const base: StagedMediaSnapshot = { format: 'staged-media-v1', revision: row.revision as number, sourceRevisionId: row.sourceRevisionId, creatorId: row.creatorId }
  if (row.media === undefined) return base
  if (!row.media || typeof row.media !== 'object') return null
  const media = row.media as Record<string, unknown>
  if ((media.kind !== 'photo' && media.kind !== 'video') || typeof media.mime !== 'string' || typeof media.extension !== 'string' || typeof media.size !== 'number' || !Number.isSafeInteger(media.size) || media.size <= 0) return null
  const formats: Record<string, { mime: string; kind: 'photo' | 'video'; maxBytes: number }> = {
    jpg: { mime: 'image/jpeg', kind: 'photo', maxBytes: 10 * 1024 * 1024 },
    png: { mime: 'image/png', kind: 'photo', maxBytes: 10 * 1024 * 1024 },
    webp: { mime: 'image/webp', kind: 'photo', maxBytes: 10 * 1024 * 1024 },
    mp4: { mime: 'video/mp4', kind: 'video', maxBytes: 500 * 1024 * 1024 },
  }
  const format = formats[media.extension]
  if (!format || format.mime !== media.mime || format.kind !== media.kind || media.size > format.maxBytes) return null
  return { ...base, media: { kind: media.kind, mime: media.mime, extension: media.extension, size: media.size } }
}
