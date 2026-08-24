"use client"

import { type ComponentPropsWithoutRef } from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"

// next-themes must wrap children from the FIRST render. Gating it behind a
// `mounted` flag makes its inline theme <script> mount client-side, which
// React refuses to execute ("Encountered a script tag while rendering React
// component"). Hydration mismatches are covered by suppressHydrationWarning
// on <html> in app/layout.tsx instead.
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
