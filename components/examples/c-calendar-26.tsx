"use client"

/**
 * Date picker with a month/year caption — adapted from ReUI's `c-calendar-26`
 * (installed 2026-09-24) with four changes this dialog needs:
 *
 * 1. CONTROLLED. Upstream owns its own `date` state, so the form could never
 *    read what the operator picked. Here `date` and `onSelect` are props.
 * 2. Indonesian long month, no comma: "19 September 2026". Upstream's
 *    `format(date, "LLL dd, y")` renders "Sep 19, 2026" — the user's order and
 *    a comma both wrong for this dashboard.
 * 3. `id` forwarded, so the field label can point at the trigger.
 * 4. The year grid honours `endDate` too, not just `startDate` — upstream
 *    checked only the lower bound, so months past the end year were clickable
 *    and silently produced a date the caller had to re-validate.
 *
 * Kept from upstream: the month/year switcher (click the caption), the
 * year list, and the calendar inside a Card inside a Popover — that shape is
 * why it was picked over the plain DatePickerWithRange already in the repo.
 */

import {
  Dispatch,
  HTMLAttributes,
  ReactNode,
  SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react"
import {
  eachMonthOfInterval,
  eachYearOfInterval,
  endOfYear,
  format,
  isAfter,
  isBefore,
  startOfYear,
} from "date-fns"
import { id as localeId } from "date-fns/locale"
import type { CaptionLabelProps, MonthGridProps } from "react-day-picker"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent } from "@/components/ui/card"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { CalendarIcon, ChevronDownIcon } from "lucide-react"

/** "19 September 2026" — long month, no comma, no slashes. */
const DISPLAY_FORMAT = "d MMMM yyyy"

export function Pattern({
  date,
  onSelect,
  id,
  placeholder = "Pilih tanggal",
  className,
  invalid = false,
  startDate,
  endDate,
}: {
  /** The selected day, or undefined for none. */
  date: Date | undefined
  onSelect: (date: Date | undefined) => void
  id?: string
  placeholder?: string
  className?: string
  /** Red border, matching the `Input` primitive's `aria-invalid` treatment. */
  invalid?: boolean
  /** Earliest selectable day; also bounds the year list. */
  startDate?: Date
  /** Latest selectable day. */
  endDate?: Date
}) {
  const today = new Date()
  const [month, setMonth] = useState(date ?? today)
  const [isYearView, setIsYearView] = useState(false)
  const [selectedYear, setSelectedYear] = useState<number | null>(null)

  // The range is ±10 years around today unless the caller narrows it — the
  // publication form allows a small window, so a year far off is a typo, not a
  // legitimate backfill.
  const startYear = today.getFullYear() - 10
  const endYear = today.getFullYear() + 10
  const rangeStart = startDate ?? startOfYear(new Date(startYear, 0))
  const rangeEnd = endDate ?? endOfYear(new Date(endYear, 11))

  const years = eachYearOfInterval({
    end: endOfYear(rangeEnd),
    start: startOfYear(rangeStart),
  })

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          id={id}
          variant={"outline"}
          aria-invalid={invalid || undefined}
          className={cn(
            "group/pick-date w-full justify-between font-normal",
            className,
          )}
        >
          <span className={cn("truncate", date && "text-foreground")}>
            {date ? format(date, DISPLAY_FORMAT, { locale: localeId }) : placeholder}
          </span>
          <CalendarIcon
            aria-hidden="true"
            className="text-muted-foreground/80 group-hover:text-foreground shrink-0 transition-colors"
          />
        </Button>
      </PopoverTrigger>
      {/* Above the dialog that opened it. `PopoverContent` ships z-50, and
          this form is z-[60] because it has to clear the Workspace — so a
          default popover paints UNDERNEATH the form's own body, and the footer
          swallows every click meant for a day. */}
      <PopoverContent align="start" className="z-[70] w-auto p-0">
        <Card className="p-0">
          <CardContent className="p-0">
            <Calendar
              locale={localeId}
              classNames={{
                month_caption: "justify-start",
                nav: "flex items-center w-full absolute inset-x-0 justify-end pointer-events-none [&>button]:pointer-events-auto",
              }}
              components={{
                CaptionLabel: (props: CaptionLabelProps) => (
                  <CaptionLabel
                    isYearView={isYearView}
                    setIsYearView={(val) => {
                      setIsYearView(val)
                      if (!val) setSelectedYear(null)
                    }}
                    {...props}
                  />
                ),
                MonthGrid: (props: MonthGridProps) => {
                  return (
                    <MonthGrid
                      className={props.className}
                      currentMonth={month.getMonth()}
                      currentYear={month.getFullYear()}
                      endDate={rangeEnd}
                      isYearView={isYearView}
                      onMonthSelect={(selectedMonth: Date) => {
                        setMonth(selectedMonth)
                        setIsYearView(false)
                        setSelectedYear(null)
                      }}
                      startDate={rangeStart}
                      years={years}
                      selectedYear={selectedYear}
                      setSelectedYear={setSelectedYear}
                    >
                      {props.children}
                    </MonthGrid>
                  )
                },
              }}
              defaultMonth={date ?? today}
              endMonth={rangeEnd}
              mode="single"
              month={month}
              onMonthChange={setMonth}
              onSelect={onSelect}
              selected={date}
              startMonth={rangeStart}
              disabled={
                // `Matcher` rejects an explicit `undefined` on either key, so
                // each bound is included only when the caller set it.
                startDate && endDate
                  ? { before: startDate, after: endDate }
                  : startDate
                    ? { before: startDate }
                    : endDate
                      ? { after: endDate }
                      : undefined
              }
            />
          </CardContent>
        </Card>
      </PopoverContent>
    </Popover>
  )
}

function MonthGrid({
  className,
  children,
  isYearView,
  years,
  currentYear,
  currentMonth,
  onMonthSelect,
  selectedYear,
  setSelectedYear,
  startDate,
  endDate,
}: {
  className?: string
  children: ReactNode
  isYearView: boolean
  years: Date[]
  currentYear: number
  currentMonth: number
  onMonthSelect: (date: Date) => void
  selectedYear: number | null
  setSelectedYear: Dispatch<SetStateAction<number | null>>
  startDate: Date
  endDate: Date
}) {
  const scrollAreaRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isYearView && scrollAreaRef.current) {
      const activeElement = scrollAreaRef.current.querySelector(
        "[data-active='true']",
      ) as HTMLElement | null

      if (activeElement) {
        activeElement.scrollIntoView({ block: "center" })
      }
    }
  }, [isYearView, selectedYear])

  return (
    <div className="relative">
      <table className={className}>{children}</table>
      {isYearView && (
        <div className="bg-background absolute inset-0 z-20 -m-2">
          <div className="h-full" ref={scrollAreaRef}>
            <ScrollArea className="h-full">
              <div className="px-3 pt-1 pb-3">
                {selectedYear === null ? (
                  <div className="grid grid-cols-4 gap-2">
                    {years.map((year) => {
                      const y = year.getFullYear()
                      const isCurrent = y === currentYear
                      return (
                        <Button
                          key={y}
                          variant={isCurrent ? "default" : "outline"}
                          size="sm"
                          className="h-8"
                          data-active={isCurrent}
                          onClick={() => setSelectedYear(y)}
                        >
                          {y}
                        </Button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="px-2"
                        onClick={() => setSelectedYear(null)}
                      >
                        <ChevronDownIcon className="mr-1 size-4 rotate-90" />
                        {selectedYear}
                      </Button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {eachMonthOfInterval({
                        start: startOfYear(new Date(selectedYear, 0)),
                        end: endOfYear(new Date(selectedYear, 0)),
                      }).map((month) => {
                        const isCurrent =
                          month.getMonth() === currentMonth &&
                          selectedYear === currentYear

                        // Upstream only checked the lower bound, so a month past
                        // `endDate` stayed clickable and produced a day the
                        // caller then had to reject.
                        const isDisabled =
                          isBefore(month, startOfYear(startDate)) ||
                          isAfter(month, endOfYear(endDate))

                        return (
                          <Button
                            key={month.getTime()}
                            variant={isCurrent ? "default" : "outline"}
                            size="sm"
                            className="h-8"
                            data-active={isCurrent}
                            disabled={isDisabled}
                            onClick={() => onMonthSelect(month)}
                          >
                            {format(month, "MMM", { locale: localeId })}
                          </Button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>
        </div>
      )}
    </div>
  )
}

function CaptionLabel({
  children,
  isYearView,
  setIsYearView,
}: {
  isYearView: boolean
  setIsYearView: Dispatch<SetStateAction<boolean>>
} & HTMLAttributes<HTMLSpanElement>) {
  return (
    <Button
      className="data-[state=open]:text-muted-foreground/80 -ms-2 flex items-center gap-2 text-sm font-medium hover:bg-transparent [&[data-state=open]>svg]:rotate-180"
      data-state={isYearView ? "open" : "closed"}
      onClick={() => setIsYearView((prev) => !prev)}
      size="sm"
      variant="ghost"
    >
      {children}
      <ChevronDownIcon
        aria-hidden="true"
        className="text-muted-foreground/80 shrink-0 transition-transform duration-200"
      />
    </Button>
  )
}
