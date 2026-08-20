"use client"

import { useTheme } from "next-themes"
import { MoonIcon, SunIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip"
import { useEffect, useState } from "react"

export function ThemeToggle() {
  const { theme, setTheme, systemTheme } = useTheme()
  const [currentTheme, setCurrentTheme] = useState<theme>(theme)

  // Update currentTheme when theme changes
  useEffect(() => {
    setCurrentTheme(theme === "system" ? systemTheme : theme)
  }, [theme, systemTheme])

  const toggleTheme = () => {
    setCurrentTheme(currentTheme === "dark" ? "light" : "dark")
    setTheme(currentTheme === "dark" ? "light" : "dark")
  }

  return (
    <TooltipProvider delayDuration={0}>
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
          {currentTheme === "dark" ? "Mode cahaya" : "Mode gelap"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
