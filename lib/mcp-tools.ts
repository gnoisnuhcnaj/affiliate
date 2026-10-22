import { nanoid } from 'nanoid'
import type { DbConnection } from '@/db'
import {
  attachFailureScreenshot,
  claimTask,
  failTask,
  fetchAndAssignTasks,
  getAssignedTask,
} from './api-tasks'
import { reportHunt } from './api-hunts'
import { reportPosting } from './api-postings'
import { logActivity } from './activity-log'
import {
  completeRefresh,
  listQueuedRefresh,
  recordSnapshot,
} from './api-unggahan-metrics'
import { parseFailReason, parseHuntsInput, parsePostingsInput, parseUnggahanMetricsReport } from './api-inputs'
import { extensionFor, validatePhoto } from './photos'
import { uploadPhoto, r2Configured } from './r2'
import { agentScreenshotObjectKey } from './media-object-key'
import { getTrackerSummary, listContentPhotos } from './api-content'

/**
 * MCP tool catalog for the Hermes agent — the same operations the REST API
 * exposes under app/api/agent/, plus two read-only content/tracker queries.
 * Scope boundary (deliberate, see docs/adr/0005-mcp-server.md): writes cover
 * ONLY the posting-tracker cycle; master data (products/contents/settings/
 * accounts) has no write tools. Error strings mirror the REST routes exactly
 * so both interfaces speak one contract.
 */

/** Plain JSON Schema objects (no zod): the low-level Server serves them as-is in tools/list. */
export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
    additionalProperties: boolean
  }
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'heartbeat',
    description: 'Tandai agent masih hidup. Panggil di awal setiap siklus kerja.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'fetchTasks',
    description:
      'Ambil task posting yang siap (maksimal `limit`, default 5, rentang 1–20). Task langsung ' +
      'di-assign ke akun yang masih punya sisa kuota harian. Kembalikan daftar payload lengkap ' +
      '(foto + link affiliate + caption siap pakai).',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', minimum: 1, maximum: 20, description: 'Default 5.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'claimTask',
    description:
      'Konfirmasi task sedang dikerjakan (perpanjang jam staleness 1 jam). Hanya valid saat status assigned.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' } },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'attachFailureScreenshot',
    description:
      'Unggah screenshot blocker SEBELUM melapor gagal. Kirim gambar sebagai base64 (maks ~7MB setelah decode; ' +
      'format JPG/PNG/WebP). Gagal di sini tidak mengubah status task.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        dataBase64: { type: 'string', maxLength: 10_000_000, description: 'Isi file base64 (tanpa prefix data:).' },
        mimeType: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp'] },
      },
      required: ['taskId', 'dataBase64', 'mimeType'],
      additionalProperties: false,
    },
  },
  {
    name: 'failTask',
    description:
      'Laporkan task gagal karena blocker nyata (task tidak akan dicoba ulang otomatis). Upload screenshot dulu bila ada.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, reason: { type: 'string', description: 'Default "unknown error".' } },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'reportPosting',
    description:
      'Lapor komentar berhasil disebar. WAJIB lengkap: taskId, commentPermalink, captionUsed, postedAt (ISO), ' +
      'dan targetSnapshot (metrik target saat dikomentari). postedAt dinormalisasi ke UTC oleh server.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        commentPermalink: { type: 'string', maxLength: 500 },
        captionUsed: { type: 'string', maxLength: 5000 },
        postedAt: { type: 'string', description: 'Timestamp ISO; boleh dengan offset zona waktu.' },
        targetSnapshot: {
          type: 'object',
          properties: {
            authorUsername: { type: 'string' },
            postText: { type: 'string' },
            metrics: {
              type: 'object',
              properties: {
                likes: { type: 'number' },
                replies: { type: 'number' },
                reposts: { type: 'number' },
                quotes: { type: 'number' },
              },
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
      },
      required: ['taskId', 'commentPermalink', 'captionUsed', 'postedAt'],
      additionalProperties: false,
    },
  },
  {
    name: 'reportHunt',
    description:
      'Setor postingan viral hasil hunting (sekali per hari). Hunt baru otomatis menjadi task pending untuk Content yang eligible.',
    inputSchema: {
      type: 'object',
      properties: {
        postUrl: { type: 'string', description: 'URL http(s) postingan Threads.' },
        authorUsername: { type: 'string', maxLength: 100 },
        postText: { type: 'string', maxLength: 5000 },
        postedAt: { type: 'string' },
        metrics: {
          type: 'object',
          properties: {
            likes: { type: 'number' },
            replies: { type: 'number' },
            reposts: { type: 'number' },
            quotes: { type: 'number' },
          },
          additionalProperties: false,
        },
      },
      required: ['postUrl', 'authorUsername'],
      additionalProperties: false,
    },
  },
  {
    name: 'listContentPhotos',
    description:
      'Baca (read-only): daftar foto konten siap posting dari gallery /content — url publik, nama produk, brand, PIC, catatan, dan link affiliate efektif.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', minimum: 1, maximum: 50, description: 'Default 20.' },
        productId: { type: 'string', description: 'Filter opsional per produk terdaftar.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'getTrackerSummary',
    description:
      'Baca (read-only): ringkasan tracker — task per status, sisa kuota harian tiap akun (batas hari WIB), hunt baru, dan 5 posting terakhir.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'listUnggahanMetricsQueue',
    description:
      'Ambil antrean unggahan yang minta diukur engagement-nya (staff menekan Refresh di halaman Uploaded). ' +
      'Item tetap di antrean sampai reportUnggahanMetrics diterima — aman untuk retry.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', minimum: 1, maximum: 100, description: 'Default 20.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'reportUnggahanMetrics',
    description:
      'Lapor hasil pengukuran satu unggahan dari antrean. Setiap laporan jadi snapshot immutable; nama metric bebas ' +
      '(maks 30 key numerik >= 0) supaya platform baru tidak butuh migrasi. Menghapus item dari antrean.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID unggahan dari listUnggahanMetricsQueue.' },
        metrics: {
          type: 'object',
          description: 'Angka engagement hasil pengukuran; key bebas (maks 50 karakter, mulai huruf), nilai angka >= 0.',
          additionalProperties: { type: 'number' },
        },
        measuredAt: { type: 'string', description: 'Timestamp ISO pengukuran; default waktu server.' },
      },
      required: ['id', 'metrics'],
      additionalProperties: false,
    },
  },
]

export interface ToolResult {
  isError: boolean
  text: string
}

function ok(value: unknown): ToolResult {
  return { isError: false, text: JSON.stringify(value) }
}

function err(message: string): ToolResult {
  return { isError: true, text: message }
}

/** Storage seam so tests can fake uploads without vi.mock gymnastics. */
export interface McpStorage {
  r2Configured(): boolean
  uploadPhoto(filename: string, bytes: Uint8Array, contentType: string): Promise<void>
}

const defaultStorage: McpStorage = { r2Configured, uploadPhoto }

/**
 * Dispatch a tools/call to its implementation. Every failure returns an
 * isError result carrying the EXACT error string the equivalent REST route
 * would produce (400/401/409/503 semantics collapse into isError text).
 */
export async function dispatchTool(
  db: DbConnection,
  name: string,
  args: Record<string, unknown>,
  storage: McpStorage = defaultStorage,
): Promise<ToolResult> {
  try {
    switch (name) {
      case 'heartbeat': {
        await logActivity(db, 'heartbeat')
        return ok({ ok: true })
      }
      case 'fetchTasks': {
        // Same clamp as GET /api/agent/tasks.
        const limit = Math.min(Math.max(Number(args.limit ?? 5) || 5, 1), 20)
        const tasks = await fetchAndAssignTasks(db, limit)
        return ok({ tasks })
      }
      case 'claimTask': {
        if (!args.taskId) return err('taskId is required')
        const okClaim = await claimTask(db, args.taskId as string)
        if (!okClaim) return err('task not in assigned state')
        return ok({ ok: true })
      }
      case 'attachFailureScreenshot': {
        return await attachScreenshot(db, args, storage)
      }
      case 'failTask': {
        if (!args.taskId) return err('taskId is required')
        const reason = parseFailReason({ reason: args.reason })
        const okFail = await failTask(db, args.taskId as string, reason)
        if (!okFail) return err('task not in assigned state')
        return ok({ ok: true })
      }
      case 'reportPosting': {
        const parsed = parsePostingsInput(args)
        if (!parsed.ok) return err(parsed.error)
        const okPost = await reportPosting(db, parsed.value)
        if (!okPost) return err('task not in assigned state')
        return ok({ ok: true })
      }
      case 'reportHunt': {
        const parsed = parseHuntsInput(args)
        if (!parsed.ok) return err(parsed.error)
        const result = await reportHunt(db, parsed.value)
        return ok(result)
      }
      case 'listContentPhotos':
        return ok(await listContentPhotos(db, { limit: args.limit as number | undefined, productId: args.productId as string | undefined }))
      case 'getTrackerSummary':
        return ok(await getTrackerSummary(db))
      case 'listUnggahanMetricsQueue': {
        // Same clamp as GET /api/agent/unggahan-metrics/queue.
        const limit = Math.min(Math.max(Number(args.limit ?? 20) || 20, 1), 100)
        const queue = await listQueuedRefresh(db)
        return ok({ queue: queue.slice(0, limit) })
      }
      case 'reportUnggahanMetrics': {
        const parsed = parseUnggahanMetricsReport(args)
        if (!parsed.ok) return err(parsed.error)
        const recorded = await recordSnapshot(db, parsed.value.id, parsed.value.metrics, 'agent', parsed.value.measuredAt)
        if (!recorded) return err('unggahan tidak ditemukan')
        await completeRefresh(db, parsed.value.id)
        return ok({ ok: true, delta: recorded.delta })
      }
      default:
        return err(`Unknown tool: ${name}`)
    }
  } catch (error) {
    console.error(`MCP tool ${name} error:`, error)
    return err(`Tool ${name} failed`)
  }
}

/**
 * Mirror of app/api/agent/tasks/[id]/screenshot/route.ts, byte-for-byte in
 * spirit: storage configured → task state checked BEFORE any upload (no
 * orphan bytes) → decode → validatePhoto → nanoid filename → upload → attach.
 */
async function attachScreenshot(
  db: DbConnection,
  args: Record<string, unknown>,
  storage: McpStorage,
): Promise<ToolResult> {
  if (!args.taskId || !args.dataBase64 || !args.mimeType) {
    return err('taskId, dataBase64, mimeType are required')
  }
  if (!storage.r2Configured()) {
    return err('Object storage belum dikonfigurasi di server (env S3_*: endpoint, access key, secret, bucket, public URL)')
  }
  const taskId = args.taskId as string
  const task = await getAssignedTask(db, taskId)
  if (!task) return err('task not in assigned state')

  const mimeType = args.mimeType as string
  const buffer = Buffer.from(String(args.dataBase64), 'base64')
  const validationError = validatePhoto(mimeType, buffer.byteLength)
  if (validationError) return err(validationError)

  const filename = agentScreenshotObjectKey(nanoid(), extensionFor(mimeType))
  await storage.uploadPhoto(filename, new Uint8Array(buffer), mimeType)

  const attached = await attachFailureScreenshot(db, taskId, filename)
  if (!attached) return err('task not in assigned state')
  return ok({ ok: true, filename })
}
