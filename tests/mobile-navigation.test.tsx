// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MobileNavigationInset, MobileNavigationTitle } from '@/components/mobile-navigation'

const sidebar = vi.hoisted(() => ({ isMobile: true, openMobile: false, mobileDragProgress: null as number | null, setOpenMobile: vi.fn() }))
vi.mock('@/components/ui/sidebar', () => ({
  useSidebar: () => sidebar,
  SidebarInset: ({ children, ...props }: React.ComponentProps<'main'>) => <main {...props}>{children}</main>,
}))
vi.mock('@/hooks/use-current-user', () => ({ useCurrentUser: () => ({ user: { name: 'Test User' } }) }))
afterEach(() => { cleanup(); sidebar.isMobile = true; sidebar.openMobile = false; sidebar.mobileDragProgress = null; vi.clearAllMocks() })

describe('mobile title navigation', () => {
  it('makes the page title a rounded-full button pill trigger on mobile, without an icon or avatar', () => {
    const { container } = render(<h2><MobileNavigationTitle>Team</MobileNavigationTitle></h2>)
    expect(screen.queryByText('TU')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
    const trigger = screen.getByRole('button', { name: /Team.*Buka navigasi/ })
    expect(trigger.className).toContain('rounded-full')
    expect(trigger.className).toContain('h-9')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    expect(sidebar.setOpenMobile).toHaveBeenCalledWith(true)
  })
  it('clears the page transform when mobile navigation is closed so text stays crisp', () => {
    sidebar.openMobile = false
    const { container } = render(<MobileNavigationInset>Page</MobileNavigationInset>)
    expect(container.querySelector('main')?.style.transform).toBe('')
  })
  it('renders plain title text on desktop', () => {
    sidebar.isMobile = false
    render(<h2><MobileNavigationTitle>Team</MobileNavigationTitle></h2>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Team' })).toBeTruthy()
  })
  it('tracks the leftward dismiss gesture without a competing CSS transition', () => {
    sidebar.openMobile = true
    sidebar.mobileDragProgress = 0.5
    const { container } = render(<MobileNavigationInset>Page</MobileNavigationInset>)
    const main = container.querySelector('main')!
    expect(main.style.transform).toContain('* 0.5')
    expect(main.style.transform).not.toContain('-1 *')
    expect(main.style.transitionDuration).toBe('0ms')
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
