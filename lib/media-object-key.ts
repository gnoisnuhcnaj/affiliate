/** Keys are storage identifiers, never filesystem paths. Legacy flat keys remain valid. */
export function safeMediaObjectKey(key: string): boolean {
  if (!key || key.length > 1024 || /[\\%?#\u0000-\u001f\u007f]/.test(key)) return false
  const segments = key.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.trim() !== segment)) return false
  if (segments.length === 1) return true
  if (segments.some((segment) => !/^[A-Za-z0-9_.-]+$/.test(segment))) return false
  if (segments[0] === 'contents') return segments.length === 3 && /^\d{3,}-[SCR]$/.test(segments[1])
  if (segments[0] === 'products' || segments[0] === 'staging') return segments.length === 3
  return segments.length === 3 && segments[0] === 'agent' && segments[1] === 'screenshots'
}

export function encodedMediaKey(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/')
}

function identifier(value: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Identitas storage tidak valid')
  return value
}

function mediaFilename(uniqueId: string, extension: string): string {
  if (!/^(jpg|jpeg|png|webp|mp4|webm|mov)$/.test(extension)) throw new Error('Ekstensi media tidak valid')
  return `${identifier(uniqueId)}.${extension}`
}

export function finalContentObjectKey(code: string, slot: number, uniqueId: string, extension: string): string {
  if (!/^\d{3,}-[SCR]$/.test(code) || !Number.isSafeInteger(slot) || slot < 1) throw new Error('Kode atau posisi Content tidak valid')
  return `contents/${code}/${code}_${String(slot).padStart(2, '0')}_${mediaFilename(uniqueId, extension)}`
}

export function finalProductObjectKey(productId: string, slot: number, uniqueId: string, extension: string): string {
  if (!Number.isSafeInteger(slot) || slot < 1) throw new Error('Posisi foto produk tidak valid')
  return `products/${identifier(productId)}/${productId}_${String(slot).padStart(2, '0')}_${mediaFilename(uniqueId, extension)}`
}

export function stagedObjectKey(operationId: string, uniqueId: string, extension: string): string {
  return `staging/${identifier(operationId)}/${mediaFilename(uniqueId, extension)}`
}

export function agentScreenshotObjectKey(uniqueId: string, extension: string): string {
  return `agent/screenshots/${mediaFilename(uniqueId, extension)}`
}
