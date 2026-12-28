"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"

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

function DialogCloseButton({ className }: { className?: string }) {
  return (
    <DialogPrimitive.Close data-slot="dialog-close" asChild>
      <Button
        variant="outline"
        size="icon"
        className={cn(SETTINGS_ROUND_BUTTON, "absolute top-3 right-4 z-20", className)}
      >
        <XIcon />
        <span className="sr-only">Close</span>
      </Button>
    </DialogPrimitive.Close>
  )
}

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onOpenAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const close = usePanelClose(showCloseButton)
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event)
          focusPastCloseButton(event, "dialog-close")
        }}
        className={cn(
          SETTINGS_SURFACE,
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto rounded-[2rem] p-5 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        <PanelCloseContext.Provider value={close.value}>
          {children}
          {close.drawOwn && <DialogCloseButton />}
        </PanelCloseContext.Provider>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const close = React.useContext(PanelCloseContext)
  // A header kept only for screen readers must not take the button with it.
  const showClose = Boolean(close?.show) && !className?.split(" ").includes("sr-only")
  const claim = showClose ? close?.claim : undefined
  React.useLayoutEffect(() => claim?.(), [claim])
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        SETTINGS_TOP_FADE,
        "sticky -top-5 -mx-5 -mt-5 -mb-3 flex shrink-0 min-h-17 flex-col justify-center gap-1 px-5 py-3 before:h-[calc(100%+0.5rem)]",
        showClose && "pr-[4.75rem]",
        className
      )}
      {...props}
    >
      {showClose && <DialogCloseButton />}
      {children}
    </div>
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        SETTINGS_BOTTOM_FADE,
        SETTINGS_FOOTER_BUTTONS,
        "-bottom-5 -mx-5 -mt-3 -mb-5 flex flex-row flex-wrap items-center gap-2 px-5 pt-6 pb-5",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-base leading-tight font-medium",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
