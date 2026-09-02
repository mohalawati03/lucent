"use client"

import * as React from "react"

/**
 * The features row with its ice dots — and the reason it is a client island.
 *
 * The founder wants both halves of a contradiction, and both halves are
 * right: the dots between features are part of the design ("i liked those,
 * bring them back"), and the row must centre perfectly on a phone, where it
 * wraps. Those fight because each dot lives INSIDE the item that follows it:
 * whichever item happens to begin a wrapped line drags a dot to the line's
 * start, and that line sits 18px off-centre under a centred heading. CSS
 * cannot see line starts, so no class fixes this — the only honest answer is
 * to LOOK at where the lines actually broke and hide exactly the dots that
 * landed at a line's start.
 *
 * That is all this component does. After layout (and again on every resize,
 * and once the fonts land, since a swapped font re-wraps the row) it walks
 * the items: an item whose top differs from the previous item's top began a
 * new line, so its dot is hidden; every other dot shows. On one line — every
 * width from sm up — nothing is ever hidden and the row is pixel-identical
 * to the static markup it replaced.
 */
export function IncludesRow({ items }: { items: string[] }) {
  const listRef = React.useRef<HTMLUListElement>(null)

  React.useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return

    /* THE MEASUREMENT MUST NOT MOVE THE GROUND IT MEASURES (founder: the
       row "IS GLITCHING"). Hiding a line-leading dot re-wraps the row, which
       can make a DIFFERENT item the line start, which the observer then
       reacts to - and the dots argue forever at 60fps. So: restore every dot,
       force one reflow, read the line starts from that single stable truth,
       then write - and ignore the observer echo of our own write by only
       re-measuring when the list's WIDTH changed, which is the one thing our
       writes never touch. */
    let lastWidth = -1
    const settle = (force: boolean) => {
      const width = list.clientWidth
      if (!force && width === lastWidth) return
      lastWidth = width
      const rows = Array.from(list.children) as HTMLElement[]
      const dots = rows
        .map((row) => row.querySelector<HTMLElement>("[data-dot]"))
        .filter((dot): dot is HTMLElement => dot !== null)
      dots.forEach((dot) => { dot.style.display = "" })
      void list.offsetHeight // commit the all-dots layout before reading it
      const starts = rows.map(
        (row, index) => index > 0 && row.offsetTop !== rows[index - 1].offsetTop
      )
      rows.forEach((row, index) => {
        const dot = row.querySelector<HTMLElement>("[data-dot]")
        if (dot) dot.style.display = starts[index] ? "none" : ""
      })
    }

    settle(true)
    const watch = new ResizeObserver(() => settle(false))
    watch.observe(list)
    // a late-arriving webfont re-measures every word and can re-wrap the row
    document.fonts?.ready.then(() => settle(true)).catch(() => {})
    return () => watch.disconnect()
  }, [items])

  return (
    <ul
      ref={listRef}
      className="flex max-w-3xl flex-wrap items-center justify-center gap-y-2"
    >
      {items.map((item, index) => (
        <li key={item} className="flex items-center">
          {index > 0 ? (
            <span
              data-dot
              aria-hidden="true"
              className="bg-lumen/40 mx-3.5 size-1 rounded-full"
            />
          ) : null}
          <span className="text-foreground/90 text-sm whitespace-nowrap">
            {item}
          </span>
        </li>
      ))}
    </ul>
  )
}
