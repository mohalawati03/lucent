"use client"

import * as React from "react"

import { Segmented, SegmentedItem } from "@/components/ui/segmented"

export type Choice = {
  value: string
  label: string
  icon?: React.ReactNode
}

type Props = {
  /** A server action. The form below is a real form: no JavaScript, no problem. */
  action: (formData: FormData) => void | Promise<void>
  /** The field the chosen value is submitted under. */
  name: string
  /** What is chosen now, as the server last rendered it. */
  value: string
  /** Where the action sends the browser back to. */
  path: string
  /** Names the group for a screen reader; there is no visible heading. */
  label: string
  choices: Choice[]
  /**
   * The theme is one attribute on <html> and CSS does the rest, so the click
   * can apply it in the same frame and let the cookie write catch up behind.
   * The language cannot work that way, every string on the page has to come
   * back from the server, and does not ask for it.
   */
  applyTheme?: boolean
  className?: string
}

const applyThemeAttribute = (choice: string) => {
  const root = document.documentElement
  // "system" is the ABSENCE of the attribute, which is what lets the media
  // query in globals.css answer for it.
  if (choice === "system") root.removeAttribute("data-theme")
  else root.setAttribute("data-theme", choice)
}

/**
 * The shape both preferences take. Progressive enhancement, in the honest
 * order: the form works first, and the client only makes the answer arrive
 * sooner, it holds the pressed state locally so the control responds to the
 * press rather than to the round trip.
 */
export const ChoiceGroup = ({
  action,
  name,
  value,
  path,
  label,
  choices,
  applyTheme = false,
  className,
}: Props) => {
  const [pressed, setPressed] = React.useState<string | null>(null)
  const selected = pressed ?? value
  const pathInput = React.useRef<HTMLInputElement>(null)

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    // The server rendered `path` when the LAYOUT rendered, and soft navigations
    // never re-render a layout, so by submit time it can name a page long since
    // left (tenant detail → dumped back on the list). The browser always knows
    // where it really is: stamp that into the field now, before React collects
    // the FormData. The action still runs it through safeReturnPath, and
    // without JavaScript the server-rendered value stands — no JS also means no
    // soft navigation to go stale over.
    if (pathInput.current) {
      const { pathname, search, hash } = window.location
      pathInput.current.value = pathname + search + hash
    }

    const submitter = (event.nativeEvent as SubmitEvent).submitter
    if (!(submitter instanceof HTMLButtonElement)) return

    setPressed(submitter.value)
    if (applyTheme) applyThemeAttribute(submitter.value)
  }

  return (
    <form action={action} onSubmit={onSubmit} className={className}>
      <input ref={pathInput} type="hidden" name="path" defaultValue={path} />
      {/* The track fills the form, so the layout is decided once by whatever
          places the group rather than twice, here and there. */}
      <Segmented aria-label={label} className="w-full">
        {choices.map((choice) => (
          <SegmentedItem
            key={choice.value}
            name={name}
            value={choice.value}
            aria-pressed={selected === choice.value}
          >
            {choice.icon}
            {choice.label}
          </SegmentedItem>
        ))}
      </Segmented>
    </form>
  )
}
