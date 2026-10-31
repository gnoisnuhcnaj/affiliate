// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { creatorSpaceColumns } from '@/components/creator-space-columns'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'

const row: CreatorSpaceSubmissionView = { id: 'submission', submissionCode: 'CR-001-0001', creatorProfileId: 'owner', creatorName: 'Creator', creatorId: 'creator', title: 'Content', brand: 'Brand', completedOn: null, status: 'need_review', revision: 1, latestSequence: 1, driveUrl: 'https://drive.google.com/file/d/FILE_ID_001/view', linkedContentId: null, paidAt: null, paidByName: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z' }
afterEach(cleanup)

function actions(status: CreatorSpaceSubmissionView['status'], owner = true) {
  const onHistory = vi.fn(), onRevise = vi.fn(), onEdit = vi.fn(), onRowClick = vi.fn()
  const cell = creatorSpaceColumns({ onSelect: vi.fn(), onHistory, onRevise: owner ? onRevise : undefined, onEdit: owner ? onEdit : undefined, owner }).find(column => column.id === 'actions')!.cell
  if (typeof cell !== 'function') throw new Error('Expected actions cell')
  render(<div onClick={onRowClick}>{cell({ row: { original: { ...row, status } } } as Parameters<typeof cell>[0])}</div>)
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Aksi CR-001-0001' }), { button: 0, ctrlKey: false, pointerType: 'mouse' })
  return { onHistory, onRevise, onEdit, onRowClick }
}

describe('Creator Space row actions', () => {
  it.each(['need_review', 'rejected'] as const)('opens Edit for %s without selecting the row', async status => {
    const callbacks = actions(status)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    expect(callbacks.onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: row.id, status }))
    expect(callbacks.onRevise).not.toHaveBeenCalled()
    expect(callbacks.onRowClick).not.toHaveBeenCalled()
  })
  it('keeps approved submissions locked and offers history', async () => {
    const callbacks = actions('approved')
    expect((await screen.findByRole('menuitem', { name: 'Edit' })).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Riwayat' }))
    expect(callbacks.onHistory).toHaveBeenCalledWith(row.id)
    expect(callbacks.onRevise).not.toHaveBeenCalled()
  })
  it('does not expose creator editing to staff', async () => {
    actions('need_review', false)
    expect(await screen.findByRole('menuitem', { name: 'Riwayat' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull()
  })
})
