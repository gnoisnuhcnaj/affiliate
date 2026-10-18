export const TAG_COLORS = ['neutral', 'primary', 'success', 'info', 'warning', 'destructive'] as const
export type TagColor = (typeof TAG_COLORS)[number]
export interface RegisteredTag { id: string; name: string; color: TagColor; archivedAt: string | null; revision: number }
export const TAG_COLOR_LABELS: Record<TagColor, string> = { neutral: 'Abu-abu', primary: 'Utama', success: 'Hijau', info: 'Biru', warning: 'Kuning', destructive: 'Merah' }
export const TAG_BADGE_VARIANTS = { neutral: 'secondary', primary: 'primary-light', success: 'success-light', info: 'info-light', warning: 'warning-light', destructive: 'destructive-light' } as const
