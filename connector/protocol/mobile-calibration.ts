import { z } from 'zod'

export const CALIBRATION_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'shopee'] as const
export type CalibrationPlatform = (typeof CALIBRATION_PLATFORMS)[number]

export const CALIBRATION_ROLES = [
  'create',
  'gallery',
  'next',
  'caption',
  'publish',
  'popupDismiss',
  'profileTab',
  'accountSwitcher',
  'profileHandle',
  'share',
  'copyLink',
  'cartMoreMenu',
  'cartEdit',
  'cartAddLink',
  'cartSave',
  'commentButton',
  'commentInput',
  'commentSend',
  'viewsMetric',
] as const

export type CalibrationRole = (typeof CALIBRATION_ROLES)[number]

export const CALIBRATION_ROLE_DESCRIPTIONS: Record<CalibrationRole, string> = {
  create: 'Tombol buat/unggah konten baru (+ / Buat / Postingan baru / Shopee Video)',
  gallery: 'Tombol pilih galeri atau foto/video dari HP',
  next: 'Tombol lanjut ke langkah berikutnya (Berikutnya / Next / Selesai)',
  caption: 'Kolom teks input caption atau deskripsi postingan',
  publish: 'Tombol terbitkan/posting akhir (Posting / Terbitkan / Bagikan)',
  popupDismiss: 'Tombol tutup popup pengganggu (Nanti saja / Lewati / Izinkan)',
  profileTab: 'Tab navigasi menuju halaman Profil akun sendiri',
  accountSwitcher: 'Tombol pengalih akun (Switch Account / Pengalih profil)',
  profileHandle: 'Resource ID atau pola node username/handle aktif di layar Profil',
  share: 'Tombol Bagikan / Share untuk mengambil permalink postingan',
  copyLink: 'Tombol Salin tautan / Copy link setelah posting terbit',
  cartMoreMenu: 'Menu titik tiga (...) pada video untuk membuka opsi edit/keranjang',
  cartEdit: 'Menu Edit Postingan / Tambah Produk pada video',
  cartAddLink: 'Tombol Tambahkan Link / Keranjang Kuning / Produk Affiliate',
  cartSave: 'Tombol Simpan / Terapkan perubahan keranjang produk',
  commentButton: 'Tombol buka kolom komentar pada postingan (Facebook/Instagram)',
  commentInput: 'Kolom input tulis komentar link affiliate',
  commentSend: 'Tombol kirim komentar link affiliate',
  viewsMetric: 'Resource ID atau pola node angka penayangan/views postingan',
}

export const CALIBRATION_PLATFORM_SCHEMA = z.enum(CALIBRATION_PLATFORMS)
export const CALIBRATION_ROLE_SCHEMA = z.enum(CALIBRATION_ROLES)

export const MAX_PATTERNS_PER_ROLE = 12
export const MAX_PATTERN_LENGTH = 120
export const MAX_PACKAGE_NAMES_PER_PLATFORM = 6

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasUnsafeRegexConstruct(body: string): string | null {
  if (body.length === 0 || body.length > MAX_PATTERN_LENGTH - 3) {
    return 'Panjang regex harus antara 1 sampai 117 karakter'
  }
  if (/\\[1-9]/.test(body)) {
    return 'Regex backreference tidak diizinkan demi keamanan ReDoS'
  }
  if (/\(\?</.test(body)) {
    return 'Regex lookbehind tidak diizinkan demi keamanan ReDoS'
  }
  if (/[+*?]\s*[+*]/.test(body)) {
    return 'Quantifier bertumpuk tidak diizinkan demi keamanan ReDoS'
  }
  if (/\([^)]*(?:[+*]|\{\d+,?\d*\})[^)]*\)(?:[+*]|\{\d+,?\d*\})/.test(body)) {
    return 'Quantifier bersarang (nested quantifier) tidak diizinkan demi keamanan ReDoS'
  }
  const groupCount = (body.match(/\(/g) ?? []).length
  if (groupCount > 6) {
    return 'Maksimal 6 grup kurung dalam satu regex kalibrasi'
  }
  const pipeCount = (body.match(/\|/g) ?? []).length
  if (pipeCount > 12) {
    return 'Maksimal 12 alternatif (|) dalam satu regex kalibrasi'
  }
  try {
    // Validate compilation cleanly.
    void new RegExp(body, 'i')
  } catch {
    return 'Sintaks regex tidak valid'
  }
  return null
}

/**
 * Validates one selector override entry.
 * Supported formats:
 * - Plain keyword/text (e.g. `"buat video"`, `"keranjang kuning"`)
 * - Android resource ID (e.g. `"com.shopee.id:id/btn_record"` or `"id:com.shopee.id:id/btn_record"`)
 * - Exact trimmed text/label match (`"exact:Buat Video"`)
 * - Safe bounded regex (`"re:\\b(buat\\s+video|rekam)\\b"`)
 */
export function validateCalibrationPattern(
  raw: string,
): { ok: true; normalized: string } | { ok: false; error: string } {
  const normalized = raw.trim()
  if (normalized.length === 0 || normalized.length > MAX_PATTERN_LENGTH) {
    return {
      ok: false,
      error: `Pola kalibrasi harus 1–${MAX_PATTERN_LENGTH} karakter`,
    }
  }
  if (/[\r\n\0]/.test(normalized)) {
    return { ok: false, error: 'Pola kalibrasi tidak boleh mengandung baris baru atau null byte' }
  }
  if (normalized.startsWith('re:')) {
    const body = normalized.slice(3).trim()
    const issue = hasUnsafeRegexConstruct(body)
    if (issue) return { ok: false, error: issue }
    return { ok: true, normalized: `re:${body}` }
  }
  if (normalized.startsWith('id:')) {
    const body = normalized.slice(3).trim()
    if (!body) return { ok: false, error: 'Prefix id: harus diikuti resource ID' }
    return { ok: true, normalized: `id:${body}` }
  }
  if (normalized.startsWith('exact:')) {
    const body = normalized.slice(6).trim()
    if (!body) return { ok: false, error: 'Prefix exact: harus diikuti teks label' }
    return { ok: true, normalized: `exact:${body}` }
  }
  return { ok: true, normalized }
}

export const calibrationPatternSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PATTERN_LENGTH)
  .superRefine((value, ctx) => {
    const check = validateCalibrationPattern(value)
    if (!check.ok) {
      ctx.addIssue({ code: 'custom', message: check.error })
    }
  })

const rolePatternListSchema = z.array(calibrationPatternSchema).max(MAX_PATTERNS_PER_ROLE)

export const platformCalibrationRolesSchema = z.strictObject({
  create: rolePatternListSchema.optional(),
  gallery: rolePatternListSchema.optional(),
  next: rolePatternListSchema.optional(),
  caption: rolePatternListSchema.optional(),
  publish: rolePatternListSchema.optional(),
  popupDismiss: rolePatternListSchema.optional(),
  profileTab: rolePatternListSchema.optional(),
  accountSwitcher: rolePatternListSchema.optional(),
  profileHandle: rolePatternListSchema.optional(),
  share: rolePatternListSchema.optional(),
  copyLink: rolePatternListSchema.optional(),
  cartMoreMenu: rolePatternListSchema.optional(),
  cartEdit: rolePatternListSchema.optional(),
  cartAddLink: rolePatternListSchema.optional(),
  cartSave: rolePatternListSchema.optional(),
  commentButton: rolePatternListSchema.optional(),
  commentInput: rolePatternListSchema.optional(),
  commentSend: rolePatternListSchema.optional(),
  viewsMetric: rolePatternListSchema.optional(),
})

export type PlatformCalibrationRoles = z.infer<typeof platformCalibrationRolesSchema>

const androidPackageSchema = z
  .string()
  .trim()
  .min(3)
  .max(120)
  .regex(/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}$/i, 'Format package Android tidak valid')

export const platformCalibrationBehaviorSchema = z.strictObject({
  publishTapMode: z.enum(['coordinate', 'short_press', 'ref']).optional(),
  publishTapDurationMs: z.number().int().min(40).max(500).optional(),
  postPublishWaitMs: z.number().int().min(1000).max(15000).optional(),
  postPublishRecheckWaitMs: z.number().int().min(500).max(10000).optional(),
  captionBlurBeforePublish: z.boolean().optional(),
  dumpUiRecoverySwipe: z.boolean().optional(),
})

export type PlatformCalibrationBehavior = z.infer<typeof platformCalibrationBehaviorSchema>

export const platformCalibrationOverridesSchema = z.strictObject({
  packageNames: z.array(androidPackageSchema).max(MAX_PACKAGE_NAMES_PER_PLATFORM).optional(),
  roles: platformCalibrationRolesSchema.optional(),
  behavior: platformCalibrationBehaviorSchema.optional(),
  notes: z.string().trim().max(500).optional(),
  updatedAt: z.string().max(64).optional(),
  updatedBy: z.string().max(120).optional(),
})

export type PlatformCalibrationOverrides = z.infer<typeof platformCalibrationOverridesSchema>

export const mobileCalibrationConfigSchema = z.strictObject({
  version: z.number().int().nonnegative().default(1),
  updatedAt: z.string().max(64).nullable().optional(),
  platforms: z
    .strictObject({
      tiktok: platformCalibrationOverridesSchema.optional(),
      instagram: platformCalibrationOverridesSchema.optional(),
      facebook: platformCalibrationOverridesSchema.optional(),
      shopee: platformCalibrationOverridesSchema.optional(),
    })
    .default({}),
})

export type MobileCalibrationConfig = z.infer<typeof mobileCalibrationConfigSchema>

export function createEmptyMobileCalibrationConfig(): MobileCalibrationConfig {
  return {
    version: 1,
    updatedAt: null,
    platforms: {},
  }
}

export interface CompiledCalibrationMatcher {
  kind: 'exact' | 'id' | 'haystack'
  regex: RegExp
}

/** Compiles one validated calibration rule into a case-insensitive RegExp. */
export function compileCalibrationPattern(raw: string): RegExp {
  const check = validateCalibrationPattern(raw)
  if (!check.ok) {
    throw new Error(check.error)
  }
  const normalized = check.normalized
  if (normalized.startsWith('re:')) {
    return new RegExp(normalized.slice(3), 'i')
  }
  if (normalized.startsWith('id:')) {
    const body = normalized.slice(3)
    return new RegExp(`${escapeRegExp(body)}(?![a-z0-9_])`, 'i')
  }
  if (normalized.startsWith('exact:')) {
    const body = normalized.slice(6)
    return new RegExp(`^${escapeRegExp(body)}$`, 'i')
  }
  if (normalized.includes(':id/')) {
    return new RegExp(`${escapeRegExp(normalized)}(?![a-z0-9_])`, 'i')
  }
  const escaped = escapeRegExp(normalized)
  const prefix = /^[a-z0-9]/i.test(normalized) ? '\\b' : ''
  const suffix = /[a-z0-9]$/i.test(normalized) ? '\\b' : ''
  return new RegExp(`${prefix}${escaped}${suffix}`, 'i')
}

export function compileCalibrationMatcher(raw: string): CompiledCalibrationMatcher {
  const check = validateCalibrationPattern(raw)
  if (!check.ok) {
    throw new Error(check.error)
  }
  const normalized = check.normalized
  if (normalized.startsWith('exact:')) {
    return { kind: 'exact', regex: compileCalibrationPattern(normalized) }
  }
  if (normalized.startsWith('id:') || normalized.includes(':id/')) {
    return { kind: 'id', regex: compileCalibrationPattern(normalized) }
  }
  return { kind: 'haystack', regex: compileCalibrationPattern(normalized) }
}

export function compileRoleOverridePatterns(
  config: MobileCalibrationConfig | null | undefined,
  platform: CalibrationPlatform,
  role: CalibrationRole,
): RegExp[] {
  const entries = config?.platforms?.[platform]?.roles?.[role]
  if (!entries || entries.length === 0) return []
  const compiled: RegExp[] = []
  for (const entry of entries) {
    try {
      compiled.push(compileCalibrationPattern(entry))
    } catch {
      // Ignore malformed stored entries rather than breaking live uploads.
    }
  }
  return compiled
}

export function compileRoleOverrideMatchers(
  config: MobileCalibrationConfig | null | undefined,
  platform: CalibrationPlatform,
  role: CalibrationRole,
): CompiledCalibrationMatcher[] {
  const entries = config?.platforms?.[platform]?.roles?.[role]
  if (!entries || entries.length === 0) return []
  const compiled: CompiledCalibrationMatcher[] = []
  for (const entry of entries) {
    try {
      compiled.push(compileCalibrationMatcher(entry))
    } catch {
      // Ignore malformed stored entries rather than breaking live uploads.
    }
  }
  return compiled
}

export function countActiveCalibrationOverrides(
  config: MobileCalibrationConfig | null | undefined,
): {
  totalPatterns: number
  customizedPlatforms: CalibrationPlatform[]
  byPlatform: Record<CalibrationPlatform, { packageCount: number; roleCount: number; patternCount: number; updatedAt: string | null }>
} {
  const customizedPlatforms: CalibrationPlatform[] = []
  let totalPatterns = 0
  const byPlatform = {} as Record<
    CalibrationPlatform,
    { packageCount: number; roleCount: number; patternCount: number; updatedAt: string | null }
  >

  for (const platform of CALIBRATION_PLATFORMS) {
    const entry = config?.platforms?.[platform]
    const packageCount = entry?.packageNames?.length ?? 0
    const roleEntries = Object.values(entry?.roles ?? {}).filter(
      (list): list is string[] => Array.isArray(list) && list.length > 0,
    )
    const roleCount = roleEntries.length
    const behaviorCount = Object.values(entry?.behavior ?? {}).filter((v) => v !== undefined).length
    const patternCount =
      roleEntries.reduce((sum, list) => sum + list.length, 0) + packageCount + behaviorCount
    totalPatterns += patternCount
    if (patternCount > 0) customizedPlatforms.push(platform)
    byPlatform[platform] = {
      packageCount,
      roleCount,
      patternCount,
      updatedAt: entry?.updatedAt ?? null,
    }
  }

  return { totalPatterns, customizedPlatforms, byPlatform }
}
