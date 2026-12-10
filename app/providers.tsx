"use client"

import { useEffect, type ComponentPropsWithoutRef } from "react"
import { usePathname } from "next/navigation"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

// next-themes must wrap children from the FIRST render. Gating it behind a
// `mounted` flag makes its inline theme <script> mount client-side, which
// React refuses to execute ("Encountered a script tag while rendering React
// component"). Hydration mismatches are covered by suppressHydrationWarning
// on <html> in app/layout.tsx instead.
//
// The "Encountered a script tag" error that used to appear here on every dark
// load is GONE — and it was never next-themes' fault. Measured 2026-09-19:
// with a theme mismatch anywhere in the tree, React recovers from the failed
// hydration by re-rendering on the client, and that re-render is what walks
// into next-themes' inline <script> and complains. Remove the mismatch and the
// script-tag error disappears with it:
//
//   theme   old NavUser label   script-tag error
//   light   0 mismatches        0
//   dark    1 mismatch          1  (3/3 runs)
//
// The mismatch was `resolvedTheme` being undefined during SSR — see the label
// in components/app-sidebar.tsx, which now picks its half with CSS instead.
// If this error ever returns, look for a NEW mismatch; do not chase the script
// tag itself, and do not upgrade next-themes for it (0.4.6 is latest, and even
// 1.0.0-beta.0 still renders the script the same way).
function ThemeColorMetaSync() {
  const { resolvedTheme } = useTheme()
  const pathname = usePathname()

  useEffect(() => {
    if (!resolvedTheme) return
    const isCreatorSpace =
      pathname === "/creator-space" ||
      pathname?.startsWith("/creator-space/") ||
      pathname === "/freelance" ||
      pathname?.startsWith("/freelance/") ||
      pathname === "/freelance-review"
    const color =
      resolvedTheme === "dark"
        ? isCreatorSpace
          ? "#0d0e13"
          : "#09090b"
        : isCreatorSpace
          ? "#f6f8fc"
          : "#ffffff"

    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    if (metas.length === 0) {
      const meta = document.createElement("meta")
      meta.name = "theme-color"
      meta.content = color
      document.head.appendChild(meta)
    } else {
      metas.forEach((meta) => {
        meta.removeAttribute("media")
        meta.content = color
      })
    }
  }, [pathname, resolvedTheme])

  return null
}

export function ThemeProvider({
  children,
  ...props
}: ComponentPropsWithoutRef<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem {...props}>
      <ThemeColorMetaSync />
      {children}
    </NextThemesProvider>
  )
}
