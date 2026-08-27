"use client"

import { type ComponentPropsWithoutRef } from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"

// next-themes must wrap children from the FIRST render. Gating it behind a
// `mounted` flag makes its inline theme <script> mount client-side, which
// React refuses to execute ("Encountered a script tag while rendering React
// component"). Hydration mismatches are covered by suppressHydrationWarning
// on <html> in app/layout.tsx instead.
//
// Known-benign dev-only warning: even ungated, next-themes 0.4.6 (latest as of
// 2026-08) renders its inline ThemeScript via createElement("script") inside
// this client tree, so React 19 logs "Encountered a script tag..." on every
// hydration. Upstream issue, no release fixes it yet; the script still runs
// from the SSR HTML and prod output is unaffected. Do not chase it.
export function ThemeProvider({
  children,
  ...props
}: ComponentPropsWithoutRef<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem {...props}>
      {children}
    </NextThemesProvider>
  )
}
