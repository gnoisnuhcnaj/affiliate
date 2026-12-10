import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { DeploymentVersionWatcher } from '@/components/deployment-version-watcher'
import { currentServerDeploymentId } from '@/lib/deployment-version'
import { ThemeProvider } from './providers'
import './globals.css'

// ABC Diatype (Dinamo) self-hosted webfonts.
// The operator confirmed the webfont license on 2026-10-09.
const diatypeSans = localFont({
  src: [
    { path: './fonts/ABCDiatype-Regular.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ABCDiatype-Bold.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-diatype',
  display: 'swap',
})
const geistMono = localFont({
  src: './fonts/ABCDiatype-Regular.woff2',
  variable: '--font-geist-mono',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Affiliate LivouGroup',
  description: 'Dashboard affiliate Threads: library content, produk, dan monitoring agent AI',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
}

/**
 * The root layout carries only what EVERY route needs — document shell, fonts,
 * theme, toasts, tooltips. The dashboard chrome (sidebar + header) lives in the
 * `(app)` route group so that /login can render as a standalone page instead of
 * a login box squeezed inside a navigation shell it cannot use yet.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Font variables live on <html>, not <body>: Tailwind preflight consumes
  // --default-font-family (= var(--font-geist-sans)) at the html level, so
  // defining the variable any lower makes every font fall back to Times.
  return (
    <html lang="id" suppressHydrationWarning className={`${diatypeSans.variable} ${geistMono.variable}`}>
      <body className="antialiased">
        <ThemeProvider>
          {/* delayDuration 0 (the shadcn default) makes a tooltip appear the
              instant the cursor grazes a control — which then covers the very
              button being aimed at. 400ms gives a deliberate hover time to
              read, so passing the cursor over something never blocks a click.
              `disableHoverableContent` keeps an open tooltip from latching on
              when the cursor crosses it on the way to a neighbouring button. */}
          <TooltipProvider delayDuration={400} disableHoverableContent>
            {children}
          </TooltipProvider>
          <DeploymentVersionWatcher initialDeploymentId={currentServerDeploymentId()} />
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}
