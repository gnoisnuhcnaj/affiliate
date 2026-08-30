import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/app-sidebar'
import { SiteHeader } from '@/components/site-header'
import { ThemeProvider } from './providers'
import './globals.css'

// ABC Diatype (Dinamo) self-hosted webfonts. NOTE: unlicensed copies sourced
// from onlinewebfonts.com per user decision 2026-08-23 — internal tool only;
// do NOT ship to any public/commercial domain without a Dinamo web license.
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
            <SidebarProvider
              style={
                {
                  // dashboard-01 ships 72 (288px); our flat nav is tighter at 56 (224px)
                  '--sidebar-width': 'calc(var(--spacing) * 56)',
                  '--header-height': 'calc(var(--spacing) * 12)',
                } as React.CSSProperties
              }
            >
              <AppSidebar variant="inset" />
              <SidebarInset>
                <SiteHeader />
                <div className="flex flex-1 flex-col">
                  <div className="@container/main flex flex-1 flex-col">
                    <div className="flex flex-col gap-4 px-4 py-4 md:gap-6 md:py-6 lg:px-6">{children}</div>
                  </div>
                </div>
              </SidebarInset>
            </SidebarProvider>
          </TooltipProvider>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  )
}
