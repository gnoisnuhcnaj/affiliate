// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TeamAccessDialog } from '@/components/team-access-dialog'
import type { ReactNode } from 'react'

vi.mock('@/components/motion/tabs', async () => {
  const { createContext, useContext } = await import('react')
  const Context = createContext({ value: '', onValueChange: (_value: string) => {} })
  return {
    Tabs: ({ children, value, onValueChange }: { children: ReactNode; value: string; onValueChange: (value: string) => void }) => <Context.Provider value={{ value, onValueChange }}>{children}</Context.Provider>,
    TabsList: ({ children, ...props }: { children: ReactNode }) => <div role="tablist" {...props}>{children}</div>,
    TabsTrigger: ({ value, children, disabled }: { value: string; children: ReactNode; disabled?: boolean }) => { const context = useContext(Context); return <button role="tab" aria-selected={value === context.value} disabled={disabled} onClick={() => context.onValueChange(value)}>{children}</button> },
  }
})
vi.mock('@/hooks/use-current-user', () => ({ clearCurrentUserCache: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }))
const member = { id: 'member', name: 'Member QC', type: 'human', status: 'active', notes: null }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function setup(accountLevel: 'founder' | 'admin' | 'user' = 'user') {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => Response.json(init?.method === 'PATCH' ? {} : { member: { id: member.id, name: member.name, accountLevel }, pagePermissions: { '/': 'view', '/content': 'view', '/brand-product': 'view' }, revision: 'revision-one' }))
  vi.stubGlobal('fetch', fetchMock)
  const onClose = vi.fn()
  render(<TeamAccessDialog member={member} onClose={onClose} />)
  return { fetchMock, onClose }
}

describe('Founder access dialog', () => {
  it('saves independent per-page permissions without changing account level', async () => {
    const { fetchMock, onClose } = setup()
    const buttons = await screen.findAllByRole('tab', { name: 'Edit' })
    fireEvent.click(buttons[0])
    fireEvent.click(screen.getByRole('button', { name: 'Simpan akses' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    const body: Record<string, unknown> = JSON.parse(String(patch?.[1]?.body))
    expect(body).toEqual({ accountLevel: 'user', pagePermissions: { '/': 'edit', '/content': 'view', '/brand-product': 'view' }, expectedRevision: 'revision-one' })
    expect(body).not.toHaveProperty('role')
  })
  it('keeps Save clickable and rejects an all-Hide matrix with field feedback', async () => {
    const { fetchMock } = setup()
    const hidden = await screen.findAllByRole('tab', { name: 'Hide' })
    for (const tab of hidden) fireEvent.click(tab)
    const save = screen.getByRole('button', { name: 'Simpan akses' }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    expect(screen.getByText('Berikan minimal satu halaman dengan akses View, Edit, atau Manage.')).toBeTruthy()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })
  it('selects Admin without discarding the configured User matrix or offering Founder', async () => {
    const { fetchMock, onClose } = setup()
    fireEvent.click(await screen.findByRole('tab', { name: 'Admin' }))
    expect(screen.queryByRole('tab', { name: 'Founder' })).toBeNull()
    expect(screen.getAllByRole('tab', { name: 'Hide' }).every(tab => (tab as HTMLButtonElement).disabled)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Simpan akses' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body))).toMatchObject({ accountLevel: 'admin', pagePermissions: { '/': 'view', '/content': 'view', '/brand-product': 'view' } })
    expect(screen.queryByText('Pengaturan akses halaman hanya dapat diubah oleh Founder.')).toBeNull()
    expect(screen.queryByText('Umum')).toBeNull()
  })
  it('restores configured User permissions when switching back from Admin', async () => {
    setup('admin')
    fireEvent.click(await screen.findByRole('tab', { name: 'User' }))
    const edit = screen.getAllByRole('tab', { name: 'Edit' })
    expect(edit.every(tab => !(tab as HTMLButtonElement).disabled)).toBe(true)
    const view = screen.getAllByRole('tab', { name: 'View' })
    expect(view[0].getAttribute('aria-selected')).toBe('true')
    expect(view[1].getAttribute('aria-selected')).toBe('false')
  })
  it('protects Founder permissions from editing', async () => {
    setup('founder')
    await screen.findByText('Founder', { selector: '[data-slot="badge"]' })
    expect(screen.queryByRole('button', { name: 'Simpan akses' })).toBeNull()
    expect(screen.getAllByRole('tab').every(tab => (tab as HTMLButtonElement).disabled)).toBe(true)
  })
})
