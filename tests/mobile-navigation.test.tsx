// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MobileNavigationAvatar, MobileNavigationInset } from '@/components/mobile-navigation'

const sidebar = vi.hoisted(() => ({ isMobile: true, openMobile: false, setOpenMobile: vi.fn() }))
vi.mock('@/components/ui/sidebar', () => ({
  useSidebar: () => sidebar,
  SidebarInset: ({ children, ...props }: React.ComponentProps<'main'>) => <main {...props}>{children}</main>,
}))
vi.mock('@/hooks/use-current-user', () => ({ useCurrentUser: () => ({ user: { name: 'Test User' } }) }))
afterEach(() => { cleanup(); sidebar.isMobile = true; sidebar.openMobile = false; vi.clearAllMocks() })

describe('mobile avatar navigation', () => {
  it('shows initials and opens the existing mobile sidebar', () => {
    render(<MobileNavigationAvatar />)
    expect(screen.getByText('TU')).toBeTruthy()
    const trigger = screen.getByRole('button', { name: 'Buka navigasi' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    expect(sidebar.setOpenMobile).toHaveBeenCalledWith(true)
  })
  it('moves the page only when mobile navigation is open', () => {
    sidebar.openMobile = true
    const { container, rerender } = render(<MobileNavigationInset>Page</MobileNavigationInset>)
    expect(container.querySelector('main')?.getAttribute('data-mobile-navigation-open')).toBe('true')
    sidebar.isMobile = false
    rerender(<MobileNavigationInset>Page</MobileNavigationInset>)
    expect(container.querySelector('main')?.getAttribute('data-mobile-navigation-open')).toBe('false')
  })
})
