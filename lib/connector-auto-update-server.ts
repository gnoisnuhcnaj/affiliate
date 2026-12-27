import 'server-only'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { getDbOrThrow, type DbConnection } from '@/db'
import { recordConnectorBridgeRuntime } from './connector-bridge-status'
import { connectorInstallerDownload, connectorInstallerVersion } from './connector-installer'
import { authenticateMobileUploadBridge } from './mobile-upload-media'
import { WorkspaceAccessError } from './workspaces/errors'

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' } as const

const releaseManifestSchema = z.strictObject({
  channel: z.literal('internal-native-control'),
  appVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  bundleSha256: z.string().regex(/^[0-9a-f]{64}$/),
  bundleBytes: z.number().int().positive().max(5 * 1024 * 1024),
  mobileMcpVersion: z.string().min(1).max(32),
  mobileMcpEntrySha256: z.string().regex(/^[0-9a-f]{64}$/),
})

export type ConnectorReleaseManifest = z.infer<typeof releaseManifestSchema>

export interface ConnectorUpdateMeta extends ConnectorReleaseManifest {
  installerVersion: string | null
}

function defaultReleaseDir(): string {
  return path.join(process.cwd(), 'connector-release', 'native-control')
}

export async function readConnectorReleaseManifest(
  releaseDir = defaultReleaseDir(),
): Promise<ConnectorReleaseManifest | null> {
  try {
    const raw = await readFile(path.join(releaseDir, 'release-manifest.json'), 'utf8')
    const parsed = releaseManifestSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export async function readConnectorReleaseBundle(
  manifest: ConnectorReleaseManifest,
  releaseDir = defaultReleaseDir(),
): Promise<Buffer | null> {
  try {
    const bytes = await readFile(path.join(releaseDir, 'main.cjs'))
    if (bytes.byteLength !== manifest.bundleBytes) return null
    const actualHash = createHash('sha256').update(bytes).digest('hex')
    if (actualHash !== manifest.bundleSha256) return null
    return bytes
  } catch {
    return null
  }
}

/**
 * Bridge-authenticated endpoint serving internal Windows Connector update metadata
 * (`?mode=meta`), verified CJS hot-update bundle (`?mode=bundle`), and optional full
 * NSIS installer link (`?mode=installer`).
 */
export async function handleInternalConnectorUpdateRequest(
  request: Request,
  deps?: {
    db?: DbConnection
    releaseDir?: string
  },
): Promise<Response> {
  try {
    const db = deps?.db ?? (await getDbOrThrow())
    const { bridgeId } = await authenticateMobileUploadBridge(db, request.headers.get('authorization'))

    const url = new URL(request.url)
    const mode = url.searchParams.get('mode') ?? 'meta'
    const releaseDir = deps?.releaseDir ?? defaultReleaseDir()
    const running = url.searchParams.get('running')
    if (running) await recordConnectorBridgeRuntime(db, bridgeId, running).catch(() => {})

    if (mode === 'installer') {
      const version = connectorInstallerVersion()
      const downloadUrl = await connectorInstallerDownload()
      if (!version || !downloadUrl) {
        return NextResponse.json(
          { error: 'Installer penuh tidak dikonfigurasi pada server ini' },
          { status: 404, headers: PRIVATE_NO_STORE },
        )
      }
      return NextResponse.json({ installerVersion: version, downloadUrl }, { headers: PRIVATE_NO_STORE })
    }

    const manifest = await readConnectorReleaseManifest(releaseDir)
    if (!manifest) {
      return NextResponse.json(
        { error: 'Paket pembaruan connector belum tersedia pada build server ini' },
        { status: 404, headers: PRIVATE_NO_STORE },
      )
    }

    if (mode === 'meta') {
      const payload: ConnectorUpdateMeta = {
        ...manifest,
        installerVersion: connectorInstallerVersion(),
      }
      return NextResponse.json(payload, { headers: PRIVATE_NO_STORE })
    }

    if (mode === 'bundle') {
      const bytes = await readConnectorReleaseBundle(manifest, releaseDir)
      if (!bytes) {
        return NextResponse.json(
          { error: 'Integritas bundel pembaruan connector tidak valid' },
          { status: 503, headers: PRIVATE_NO_STORE },
        )
      }
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          ...PRIVATE_NO_STORE,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(bytes.byteLength),
          'X-Connector-Bundle-Sha256': manifest.bundleSha256,
        },
      })
    }

    return NextResponse.json(
      { error: 'Mode pembaruan connector tidak dikenali' },
      { status: 400, headers: PRIVATE_NO_STORE },
    )
  } catch (error) {
    if (error instanceof WorkspaceAccessError) {
      return NextResponse.json({ error: error.message }, { status: 401, headers: PRIVATE_NO_STORE })
    }
    console.error('GET /api/internal-connector-update failed:', error)
    return NextResponse.json(
      { error: 'Layanan pembaruan connector sementara tidak tersedia' },
      { status: 503, headers: PRIVATE_NO_STORE },
    )
  }
}
