"use client"

import { useTheme } from "next-themes"
import { MoonIcon, SunIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip"

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark")
  }

  // The 400ms delay matches the app-wide provider in app/layout.tsx — this
  // component used to re-open with 0, defeating it.
  return (
    <TooltipProvider delayDuration={400} disableHoverableContent>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            className="relative h-9 w-9 data-[state=open]:bg-accent"
          >
            <SunIcon className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <MoonIcon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            <span className="sr-only">Toggle tema</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent sideOffset={8}>
          {resolvedTheme === "dark" ? "Mode terang" : "Mode gelap"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
