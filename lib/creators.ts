export const CREATOR_STATUSES = ['fulltime', 'parttime', 'freelance'] as const
export type CreatorStatus = (typeof CREATOR_STATUSES)[number]
export const CREATOR_STATUS_LABELS: Record<CreatorStatus, string> = { fulltime: 'Fulltime', parttime: 'Parttime', freelance: 'Freelance' }
export interface CreatorView { id: string; name: string; firstName: string | null; lastName: string | null; employmentStatus: CreatorStatus | null; dateJoin: string | null; revision: number; archivedAt: string | null; source: 'staff' | 'freelance' | 'legacy'; selectable: boolean }
export function validateCreator(input: { name: string; employmentStatus: string; dateJoin: string }) {
  const name = input.name.replace(/\s+/g, ' ').trim()
  if (!name || name.length > 100) throw new Error('Nama wajib diisi, maksimal 100 karakter')
  if (!CREATOR_STATUSES.includes(input.employmentStatus as CreatorStatus)) throw new Error('Status wajib dipilih')
  const date = input.dateJoin
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 4) === '0000' || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('Date Join harus berupa tanggal yang valid')
  return { name, employmentStatus: input.employmentStatus as CreatorStatus, dateJoin: date }
}
