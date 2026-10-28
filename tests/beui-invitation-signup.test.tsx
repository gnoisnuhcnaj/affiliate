// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SignUpForm } from '@/components/motion/signup-form'

vi.mock('motion/react', async () => {
  const React = await import('react')
  const cache = new Map<string, React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>>()
  const motion = new Proxy({}, { get: (_target, tag: string) => {
    if (!cache.has(tag)) cache.set(tag, React.forwardRef(function MotionTestElement(props: Record<string, unknown>, ref) {
      const clean = Object.fromEntries(Object.entries(props).filter(([key]) => !['initial', 'animate', 'exit', 'transition', 'layout', 'layoutId', 'whileHover', 'whileTap', 'onAnimationComplete'].includes(key)))
      return React.createElement(tag, { ...clean, ref })
    }))
    return cache.get(tag)
  } })
  return { motion, AnimatePresence: ({ children }: { children: React.ReactNode }) => children, MotionConfig: ({ children }: { children: React.ReactNode }) => children, useReducedMotion: () => true }
})

afterEach(cleanup)

describe('BeUI invitation signup', () => {
  it('does not flag empty fields just because focus moved away', () => {
    render(<SignUpForm />)
    for (const label of ['Nama depan', 'Nama belakang', 'Email', 'Password', 'Konfirmasi password']) {
      const input = screen.getByLabelText(label, { exact: true })
      fireEvent.focus(input)
      fireEvent.blur(input)
      expect(input.getAttribute('aria-invalid')).not.toBe('true')
    }
    expect(screen.queryByText('Nama depan wajib diisi.')).toBeNull()
    expect(screen.queryByText('Email wajib diisi.')).toBeNull()
  })
  it('shows a nonempty invalid email and a nonempty password mismatch on blur', () => {
    render(<SignUpForm />)
    const email = screen.getByLabelText('Email')
    fireEvent.change(email, { target: { value: 'bukan-email' } })
    fireEvent.blur(email)
    expect(email.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(email, { target: { value: 'person@custom-domain.test' } })
    expect(email.getAttribute('aria-invalid')).not.toBe('true')
    fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'abc123' } })
    const confirmation = screen.getByLabelText('Konfirmasi password')
    fireEvent.change(confirmation, { target: { value: 'different' } })
    fireEvent.blur(confirmation)
    expect(confirmation.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(confirmation, { target: { value: 'abc123' } })
    expect(confirmation.getAttribute('aria-invalid')).not.toBe('true')
    fireEvent.change(confirmation, { target: { value: '' } })
    fireEvent.blur(confirmation)
    expect(confirmation.getAttribute('aria-invalid')).not.toBe('true')
  })
  it('requires first and last names without terms and submits valid six-character passwords', async () => {
    const onSubmit = vi.fn()
    render(<SignUpForm onSubmit={onSubmit} submitLabel="Daftar" />)
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Daftar' }))
    expect(await screen.findByText('Nama depan wajib diisi.')).toBeTruthy()
    expect(screen.getByText('Nama belakang wajib diisi.')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Nama depan'), { target: { value: 'Nama' } })
    fireEvent.change(screen.getByLabelText('Nama belakang'), { target: { value: 'Belakang' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'member@example.test' } })
    fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'abc123' } })
    fireEvent.change(screen.getByLabelText('Konfirmasi password'), { target: { value: 'abc123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Daftar' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ firstName: 'Nama', lastName: 'Belakang', email: 'member@example.test', password: 'abc123', confirmPassword: 'abc123' }))
  })
})
