export type ConnectorStage = 'enrollment' | 'initialize' | 'inventory' | 'pairing' | 'heartbeat' | 'manifest' | 'claim' | 'checkpoint' | 'receipt' | 'screen' | 'completion'
export type ConnectorCode = 'unavailable' | 'unauthorized' | 'invalid_response'
export class ConnectorFailure extends Error {
  constructor(readonly stage: ConnectorStage, readonly code: ConnectorCode = 'unavailable') {
    super(`Connector ${stage}: ${code}`)
    this.name = 'ConnectorFailure'
  }
}
export function connectorDiagnostic(error: unknown): { message: string; retryable: boolean } {
  if (!(error instanceof ConnectorFailure)) return { message: 'Operasi gagal. Periksa konfigurasi; detail sensitif tidak ditampilkan.', retryable: false }
  if (error.code === 'unauthorized') return { message: 'Akses bridge ditolak. Periksa atau pasangkan ulang melalui website.', retryable: false }
  const retryable = error.code === 'unavailable' && ['initialize', 'inventory', 'heartbeat'].includes(error.stage)
  const messages: Record<ConnectorStage, string> = {
    enrollment: 'Berkas enrollment katalog tidak valid. Periksa berkas dan alamat staging.',
    initialize: 'Mobile MCP belum dapat diinisialisasi. Periksa paket runtime.',
    inventory: 'Daftar HP belum dapat dibaca. Periksa ADB dan koneksi USB.',
    pairing: 'Pairing katalog gagal. Periksa status website sebelum membuat sesi baru.',
    heartbeat: 'Server belum menerima heartbeat. Periksa jaringan dan alamat website.',
    manifest: 'Manifest perintah atau izin fixture belum terverifikasi. Tidak ada perintah baru yang dikirim.',
    claim: 'Pengambilan pekerjaan belum pasti. Berhenti; periksa status website sebelum melanjutkan.',
    checkpoint: 'Izin pekerjaan tidak dapat dikonfirmasi. Berhenti tanpa mengulang aksi.',
    receipt: 'Receipt atau kunci device perlu diperiksa operator. Jangan hapus kunci secara otomatis.',
    screen: 'Pembacaan layar belum pasti. Periksa hasil sebelum mencoba pekerjaan baru.',
    completion: 'Konfirmasi hasil belum pasti. Jangan jalankan ulang pekerjaan.',
  }
  return { message: messages[error.stage], retryable }
}
export function summarizeAdbInventory(output: string) {
  if (Buffer.byteLength(output) > 65536 || !/^List of devices attached\r?$/m.test(output)) throw new ConnectorFailure('inventory', 'invalid_response')
  const counts = { online: 0, offline: 0, unauthorized: 0 }
  for (const line of output.split(/\r?\n/)) {
    const state = /^\S+\s+(device|offline|unauthorized)(?:\s|$)/.exec(line.trim())?.[1]
    if (state === 'device') counts.online++
    if (state === 'offline') counts.offline++
    if (state === 'unauthorized') counts.unauthorized++
  }
  return counts
}
export function listOnlinePhysicalAdbSerials(output: string): string[] {
  if (Buffer.byteLength(output) > 65536 || !/^List of devices attached\r?$/m.test(output)) throw new ConnectorFailure('inventory', 'invalid_response')
  const seen = new Set<string>()
  const serials: string[] = []
  for (const line of output.split(/\r?\n/)) {
    const serial = /^(\S+)\s+device(?:\s|$)/.exec(line.trim())?.[1]
    if (!serial || serial.startsWith('emulator-') || serial.startsWith('-') || !/^[A-Za-z0-9_.:-]{1,128}$/.test(serial)) continue
    if (seen.has(serial)) continue
    seen.add(serial)
    serials.push(serial)
    if (serials.length >= 32) break
  }
  return serials
}
