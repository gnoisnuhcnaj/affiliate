// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NewActionButton } from '@/components/new-action-button'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('motion/react', () => ({ useReducedMotion: () => motion.reduced }))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => <span data-testid="trail" aria-hidden="true" /> }))
afterEach(() => { cleanup(); motion.reduced = false })

describe('New action trail', () => {
  it('reuses the outline button and preserves clicks', () => {
    const onClick = vi.fn()
    render(<NewActionButton onClick={onClick}>+ New</NewActionButton>)
    fireEvent.click(screen.getByRole('button', { name: '+ New' }))
    expect(onClick).toHaveBeenCalledOnce()
    expect(screen.getByTestId('trail')).toBeTruthy()
    expect(screen.getByRole('button').getAttribute('data-variant')).toBe('outline')
  })
  it('uses a static border for reduced motion and no trail while disabled', () => {
    motion.reduced = true
    const view = render(<NewActionButton>+ New</NewActionButton>)
    expect(screen.queryByTestId('trail')).toBeNull()
    expect(view.container.querySelector('[aria-hidden="true"]')?.className).toContain('border-blue-500')
    view.rerender(<NewActionButton disabled>+ New</NewActionButton>)
    expect(view.container.querySelector('[aria-hidden="true"]')).toBeNull()
  })
  it('forwards Radix trigger events and refs to the actual button', () => {
    const ref = vi.fn<(node: HTMLButtonElement | null) => void>()
    render(<Dialog><DialogTrigger asChild><NewActionButton ref={ref}>+ New Product</NewActionButton></DialogTrigger><DialogContent><DialogTitle>Register Product</DialogTitle></DialogContent></Dialog>)
    expect(ref).toHaveBeenCalledWith(screen.getByRole('button', { name: '+ New Product' }))
    fireEvent.click(screen.getByRole('button', { name: '+ New Product' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})
