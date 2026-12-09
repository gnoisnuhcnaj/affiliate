/**
 * Helpers for Next.js deployment version skew detection and safe client
 * auto-reload across rolling / container deployments.
 *
 * Kept dependency-free and isomorphic so both `/api/version` (server) and
 * `<DeploymentVersionWatcher />` (client) share identical validation rules.
 */

const SAFE_DEPLOYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{4,128}$/
const RELOAD_GUARD_STORAGE_KEY = 'affiliate:dpl-reload'
export const RELOAD_GUARD_WINDOW_MS = 2 * 60_000

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

export function normalizeDeploymentId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return SAFE_DEPLOYMENT_ID_PATTERN.test(trimmed) ? trimmed : null
}

export function currentServerDeploymentId(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  return normalizeDeploymentId(env.NEXT_DEPLOYMENT_ID)
}

export function readBootDeploymentId(
  doc: Pick<Document, 'documentElement'> | null | undefined,
  fallback?: string | null,
): string | null {
  const fromHtml = normalizeDeploymentId(
    doc?.documentElement?.getAttribute('data-dpl-id'),
  )
  return fromHtml ?? normalizeDeploymentId(fallback)
}

function isEditableFocusedElement(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLTextAreaElement) {
    return !element.disabled && !element.readOnly
  }
  if (element instanceof HTMLSelectElement) {
    return !element.disabled
  }
  if (element instanceof HTMLInputElement) {
    if (element.disabled || element.readOnly) return false
    return !NON_TEXT_INPUT_TYPES.has(element.type.toLowerCase())
  }
  return element instanceof HTMLElement && element.isContentEditable
}

/**
 * Returns true when reloading immediately could discard unsaved user input or
 * disrupt an open modal/sheet/annotation workflow.
 */
export function isUserBusyEditing(doc: Document): boolean {
  if (doc.querySelector('[data-prevent-auto-reload="true"]')) return true
  if (isEditableFocusedElement(doc.activeElement)) return true

  if (
    doc.querySelector(
      '[role="dialog"][aria-modal="true"], [role="alertdialog"], [data-slot="dialog-content"], [data-slot="alert-dialog-content"], [data-slot="sheet-content"]',
    )
  ) {
    return true
  }

  for (const textarea of doc.querySelectorAll('textarea')) {
    if (!textarea.disabled && !textarea.readOnly && textarea.value.trim().length > 0) {
      return true
    }
  }

  for (const editable of doc.querySelectorAll<HTMLElement>('[contenteditable="true"]')) {
    if ((editable.textContent ?? '').trim().length > 0) {
      return true
    }
  }

  return false
}

export function canAutoReloadForDeployment(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  targetDeploymentId: string,
  now = Date.now(),
): boolean {
  if (!storage) return true
  try {
    const raw = storage.getItem(RELOAD_GUARD_STORAGE_KEY)
    if (!raw) return true
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      'at' in parsed &&
      parsed.id === targetDeploymentId &&
      typeof parsed.at === 'number' &&
      now - parsed.at < RELOAD_GUARD_WINDOW_MS
    ) {
      return false
    }
    return true
  } catch {
    return true
  }
}

export function markAutoReloadForDeployment(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  targetDeploymentId: string,
  now = Date.now(),
): void {
  if (!storage) return
  try {
    storage.setItem(
      RELOAD_GUARD_STORAGE_KEY,
      JSON.stringify({ id: targetDeploymentId, at: now }),
    )
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function isChunkLoadFailureMessage(message: unknown): boolean {
  if (typeof message !== 'string' || message.length === 0) return false
  return /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    message,
  )
}
