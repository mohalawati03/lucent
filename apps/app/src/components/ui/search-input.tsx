"use client"

import * as React from "react"
import { type VariantProps } from "class-variance-authority"
import { useTranslations } from "next-intl"
import { SearchIcon, XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { inputVariants } from "@/components/ui/input"
import { CONTROL_TRIGGER } from "@/components/ui/control"

/**
 * The one search field of the workspace: a leading magnifier, a clear button
 * that appears once there is something to clear, and a 200ms debounce that
 * lives HERE.
 *
 * The debounce is the whole point of the primitive. Every list that searched
 * was re-implementing a `window.setTimeout` in a ref (the filter chips at
 * 300ms, the command palette at 200ms, and any page that forgot it fired a
 * server round trip per keystroke — six navigations to type a receipt number).
 * A page now passes `onValueChange` and gets one call per pause, and cannot
 * accidentally ship the un-debounced version.
 *
 * The FIELD is uncontrolled from the caller's point of view — it holds the
 * keystrokes so typing is never a round trip through the parent — while `value`
 * stays available for the resets that must win: a cleared filter, a Back
 * button, a URL the server re-read. Those overwrite the draft; a keystroke
 * arriving in between does not get clobbered, because the sync only fires for a
 * `value` this component did not itself emit.
 *
 * Enter and the clear button FLUSH: an expert who types a number and hits Enter
 * gets the result immediately rather than 200ms later, which is the difference
 * between a tool that is never slow for an expert and one that always costs a
 * beat.
 */
function SearchInput({
  value,
  defaultValue,
  onValueChange,
  debounceMs = 200,
  inputSize = "default",
  className,
  wrapperClassName,
  ...props
}: Omit<
  React.ComponentProps<"input">,
  "value" | "defaultValue" | "onChange" | "type"
> &
  VariantProps<typeof inputVariants> & {
    /** The COMMITTED value. Pass it to let a reset (a cleared filter, a fresh
     *  URL) overwrite what is in the box; omit it for a purely local search. */
    value?: string
    defaultValue?: string
    /** Called once per pause, and immediately on Enter or Clear. */
    onValueChange: (value: string) => void
    debounceMs?: number
    wrapperClassName?: string
  }) {
  const t = useTranslations("ui.form")

  /* The control pill (founder notes 12 and 15) applies at the form sizes only:
     the pill has exactly one height, so a caller that ASKED for a size — a
     dense `sm` toolbar — has named the opt-out. Fitting, since the pill radius
     token is literally annotated "the search bar" in globals.css; this field is
     the control the dress was drawn from. */
  const dressed = inputSize === "default" || inputSize === "md"

  const [draft, setDraft] = React.useState(value ?? defaultValue ?? "")
  const timer = React.useRef<number | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  /** The last value this component handed the caller, so an echo of our own
   *  emission is never mistaken for an external reset. */
  const emitted = React.useRef(draft)

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  const emit = React.useCallback(
    (next: string) => {
      clearTimer()
      if (next === emitted.current) return
      emitted.current = next
      onValueChange(next)
    },
    [onValueChange]
  )

  React.useEffect(() => {
    if (value === undefined || value === emitted.current) return
    emitted.current = value
    setDraft(value)
  }, [value])

  // A pending timer on an unmounting field would fire into a dead tree.
  React.useEffect(() => clearTimer, [])

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value
    setDraft(next)
    clearTimer()
    timer.current = window.setTimeout(() => {
      timer.current = null
      emit(next)
    }, debounceMs)
  }

  const clear = () => {
    setDraft("")
    emit("")
    inputRef.current?.focus()
  }

  return (
    <div
      data-slot="search-field"
      className={cn("relative flex w-full min-w-0 items-center", wrapperClassName)}
    >
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute start-2.5 size-4 shrink-0 text-muted-foreground"
      />
      <input
        ref={inputRef}
        // type="search" for the semantics and the phone keyboard's own Search
        // key; the WebKit cancel button is suppressed because this field ships
        // its own, which is themed, 44px on touch, and labelled.
        type="search"
        data-slot="search-input"
        value={draft}
        onChange={handleChange}
        onKeyDown={(event) => {
          if (event.key === "Enter") emit(draft)
          if (event.key === "Escape" && draft !== "") {
            event.preventDefault()
            clear()
          }
        }}
        autoComplete="off"
        spellCheck={false}
        className={cn(
          inputVariants({ inputSize }),
          /* THE DRESS: the same h-11 borderless pill every closed control
             wears, so a search standing in a filter row beside the selects is
             their twin. The debounce, flush and reset mechanics above are
             untouched by what the box looks like. */
          dressed && CONTROL_TRIGGER,
          /* The dress's 2xs type is 15px; a coarse pointer must stay at 16 or
             iOS zooms the viewport on focus — the same guard inputVariants
             carries. */
          dressed && "pointer-coarse:text-base",
          // The two icon lanes, both logical, so the field mirrors whole.
          "ps-8 pe-8",
          "[&::-webkit-search-cancel-button]:appearance-none",
          className,
          /* WIDTH IS LAYOUT, NOT THE DRESS — AND IT WINS LAST (founder note 16,
             third report: "the search field is still not longer and still does
             not expand").
             THE BUG, exactly: this `w-full` used to sit ABOVE `className`, and
             every caller's dress is one of the control-skin strings, which open
             with `h-11 w-auto`. tailwind-merge keeps the LAST width in the list,
             so `w-auto` won and the <input> fell back to its INTRINSIC size —
             the HTML default of ~20 characters, about 190px — inside a wrapper
             the caller had carefully sized to 20rem and grown to 28rem on focus.
             The pill a reader sees IS the input, so the field looked short at
             rest and did not move on focus, however wide the invisible wrapper
             got. Below `className` the field fills its wrapper again, which is
             the contract this primitive documents: the WRAPPER owns the width
             (and its transition), the input owns the dress. */
          dressed && "w-full"
        )}
        {...props}
      />
      {draft !== "" && (
        <button
          type="button"
          onClick={clear}
          aria-label={t("clear")}
          /* rounded-full, not rounded-sm (founder, note 19): a square-cornered
             clear button sitting inside a fully round field was the smallest
             and most visible version of "why are some buttons round and some
             not?". Rung 1 of the radius vocabulary in ui/control.ts — anything
             you press is a capsule, and a square box is already one. */
          className="absolute end-1 flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors before:absolute before:-inset-2.5 before:hidden before:content-[''] hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:before:block"
        >
          <XIcon aria-hidden className="size-4" />
        </button>
      )}
    </div>
  )
}

export { SearchInput }
