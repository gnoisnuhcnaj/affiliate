// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoginForm } from '@/components/login-form'

const navigation = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => navigation, useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-current-user', () => ({ clearCurrentUserCache: vi.fn() }))
// happy-dom cancels native Web Animations with rejected promises on cleanup.
vi.mock('motion/react', async (original) => {
  const React = await import('react')
  const actual = await original<typeof import('motion/react')>()
  const cache = new Map<string, React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>>()
  const motion = new Proxy({}, { get: (_target, tag: string) => {
    if (!cache.has(tag)) cache.set(tag, React.forwardRef(function MotionTestElement(props: Record<string, unknown>, ref) {
      const clean = Object.fromEntries(Object.entries(props).filter(([key]) => !['initial', 'animate', 'exit', 'transition', 'layout', 'layoutRoot', 'layoutId', 'variants', 'custom', 'whileHover', 'whileTap', 'onAnimationComplete'].includes(key)))
      return React.createElement(tag, { ...clean, ref })
    }))
    return cache.get(tag)
  } })
  return { ...actual, motion, AnimatePresence: ({ children }: { children: React.ReactNode }) => children, useReducedMotion: () => true }
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); vi.useRealTimers() })

function fillCredentials() {
  fireEvent.change(screen.getByLabelText('Username / Email'), { target: { value: 'creator' } })
  const password = screen.getByLabelText('Password')
  fireEvent.change(password, { target: { value: 'test-password' } })
  fireEvent.blur(password)
}

describe('login validation lifecycle', () => {
  it('shows the logo and BEUI realm pills before credentials', () => {
    render(<LoginForm authEnabled />)
    expect(screen.getByAltText('LIVOUgroup')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Staff' }).getAttribute('aria-selected')).toBe('false')
    expect(screen.getByRole('tab', { name: 'Creator' }).getAttribute('aria-selected')).toBe('false')
    expect(screen.queryByText('Pilih Staff atau Creator untuk masuk.')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Staff' }))
    expect(screen.getByLabelText('Username / Email')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Staff' }).getAttribute('aria-selected')).toBe('true')
  })

  it('uses Login copy and toggles password visibility without submitting', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<LoginForm authEnabled initialRealm="staff" />)
    expect(screen.getByRole('heading', { name: 'Login' })).toBeTruthy()
    expect(screen.getByText('Affiliate')).toBeTruthy()
    expect(screen.queryByText('Affiliate LivouGroup')).toBeNull()
    const password = screen.getByLabelText('Password') as HTMLInputElement
    fireEvent.change(password, { target: { value: 'secret-password' } })
    expect(password.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan password' }))
    expect(password.type).toBe('text')
    expect(password.value).toBe('secret-password')
    fireEvent.click(screen.getByRole('button', { name: 'Sembunyikan password' }))
    expect(password.type).toBe('password')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('clears credentials when switching from Staff to Creator', () => {
    render(<LoginForm authEnabled initialRealm="staff" />)
    fillCredentials()
    fireEvent.click(screen.getByRole('tab', { name: 'Creator' }))
    expect((screen.getByLabelText('Username / Email') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('tab', { name: 'Creator' }).getAttribute('aria-selected')).toBe('true')
  })

  it.each(['creator', 'staff'] as const)('does not show a required error while %s navigation is pending', async (realm) => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ next: '/' }) }))
    render(<LoginForm authEnabled initialRealm={realm} />)
    fillCredentials()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Masuk' })) })
    expect(screen.getByRole('status', { name: 'Login berhasil, membuka halaman…' })).toBeTruthy()
    expect(screen.queryByText('Password wajib diisi.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Masuk' })).toBeNull()
    expect(navigation.replace).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(2999) })
    expect(navigation.replace).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(navigation.replace).toHaveBeenCalledWith(realm === 'creator' ? '/creator-space' : '/')
  })

  it('still validates an empty submission without a request', () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<LoginForm authEnabled initialRealm="creator" />)
    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(screen.getByText('Username / Email wajib diisi.')).toBeTruthy()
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
