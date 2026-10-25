// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoginForm } from '@/components/login-form'

const navigation = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => navigation, useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-current-user', () => ({ clearCurrentUserCache: vi.fn() }))

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

function fillCredentials() {
  fireEvent.change(screen.getByLabelText('ID (Username atau Email)'), { target: { value: 'creator' } })
  const password = screen.getByLabelText('Password')
  fireEvent.change(password, { target: { value: 'test-password' } })
  fireEvent.blur(password)
}

describe('login validation lifecycle', () => {
  it.each(['creator', 'staff'] as const)('does not show a required error while %s navigation is pending', async (realm) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ next: '/' }) }))
    render(<LoginForm authEnabled initialRealm={realm} />)
    fillCredentials()
    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    await waitFor(() => expect(navigation.replace).toHaveBeenCalled())
    expect(screen.queryByText('Password wajib diisi.')).toBeNull()
    expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('false')
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('')
    expect((screen.getByRole('button', { name: 'Memeriksa…' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('still validates an empty submission without a request', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<LoginForm authEnabled initialRealm="creator" />)
    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(screen.getByText('ID wajib diisi.')).toBeTruthy()
    expect(screen.getByText('Password wajib diisi.')).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows the server error and allows retry after rejected credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'ID login atau password salah' }) }))
    render(<LoginForm authEnabled initialRealm="creator" />)
    fillCredentials()
    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('ID login atau password salah'))
    expect(navigation.replace).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: 'Masuk' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('')
  })
})
