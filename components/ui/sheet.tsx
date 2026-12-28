"use client"

import * as React from "react"
import { Dialog as SheetPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { focusPastCloseButton } from "@/lib/panel-focus"
import { Button } from "@/components/ui/button"
import {
  SETTINGS_BOTTOM_FADE,
  SETTINGS_FOOTER_BUTTONS,
  SETTINGS_ROUND_BUTTON,
  SETTINGS_SURFACE,
  SETTINGS_TOP_FADE,
} from "@/lib/settings-list-styles"
import { XIcon } from "lucide-react"

/**
 * Lets the header carry the close button, so it stays in the floating bar
 * while the panel scrolls. Without a header the content draws its own.
 */
const PanelCloseContext = React.createContext<{
  show: boolean
  claim: () => () => void
} | null>(null)

function usePanelClose(show: boolean) {
  const [headers, setHeaders] = React.useState(0)
  const claim = React.useCallback(() => {
    setHeaders((count) => count + 1)
    return () => setHeaders((count) => count - 1)
  }, [])
  const value = React.useMemo(() => ({ show, claim }), [show, claim])
  return { value, drawOwn: show && headers === 0 }
}

function SheetCloseButton({ className }: { className?: string }) {
  return (
    <SheetPrimitive.Close data-slot="sheet-close" asChild>
      <Button
        variant="outline"
        size="icon"
        className={cn(SETTINGS_ROUND_BUTTON, "absolute top-3 right-4 z-20", className)}
      >
        <XIcon />
        <span className="sr-only">Close</span>
      </Button>
    </SheetPrimitive.Close>
  )
}

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  onOpenAutoFocus,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
}) {
  const close = usePanelClose(showCloseButton)
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event)
          focusPastCloseButton(event, "sheet-close")
        }}
        data-side={side}
        className={cn(
          SETTINGS_SURFACE,
          "fixed z-50 flex flex-col gap-5 bg-clip-padding text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:border-l data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=left]:sm:max-w-sm data-[side=right]:sm:inset-y-3 data-[side=right]:sm:right-3 data-[side=right]:sm:h-[calc(100dvh-1.5rem)] data-[side=right]:sm:max-w-sm data-[side=right]:sm:rounded-[2rem] data-[side=right]:sm:border data-open:animate-in data-open:fade-in-0 data-[side=bottom]:data-open:slide-in-from-bottom-10 data-[side=left]:data-open:slide-in-from-left-10 data-[side=right]:data-open:slide-in-from-right-10 data-[side=top]:data-open:slide-in-from-top-10 data-closed:animate-out data-closed:fade-out-0 data-[side=bottom]:data-closed:slide-out-to-bottom-10 data-[side=left]:data-closed:slide-out-to-left-10 data-[side=right]:data-closed:slide-out-to-right-10 data-[side=top]:data-closed:slide-out-to-top-10",
          className
        )}
        {...props}
      >
        <PanelCloseContext.Provider value={close.value}>
          {children}
          {close.drawOwn && <SheetCloseButton />}
        </PanelCloseContext.Provider>
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const close = React.useContext(PanelCloseContext)
  // A header kept only for screen readers must not take the button with it.
  const showClose = Boolean(close?.show) && !className?.split(" ").includes("sr-only")
  const claim = showClose ? close?.claim : undefined
  React.useLayoutEffect(() => claim?.(), [claim])
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        SETTINGS_TOP_FADE,
        "sticky top-0 shrink-0 flex min-h-17 flex-col justify-center gap-1 px-5 py-3 before:h-[calc(100%+0.5rem)]",
        showClose && "pr-[4.75rem]",
        className
      )}
      {...props}
    >
      {showClose && <SheetCloseButton />}
      {children}
    </div>
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        SETTINGS_BOTTOM_FADE,
        SETTINGS_FOOTER_BUTTONS,
        "mt-auto flex flex-row flex-wrap items-center gap-2 px-5 pt-6 pb-5",
        className
      )}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-base font-medium text-foreground",
        className
      )}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
