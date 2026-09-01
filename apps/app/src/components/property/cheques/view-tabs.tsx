import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { CalendarDaysIcon, ListIcon } from "lucide-react"

import { Segmented, SegmentedItem } from "@/components/ui/segmented"

/**
 * List and calendar are two views of the same cheques (§8.2), on the shared
 * Segmented primitive — which names this exact control in its own notes: "the
 * right control for a short fixed VIEW switch — the cheques list ⇄ calendar".
 *
 * The primitive now dresses the chosen view itself: the white control-pill
 * track, the INK pill for the choice — spelled against `aria-current="page"` as
 * well as `aria-pressed`, precisely for this link-based switch. The bordered
 * raised-card override this file used to carry (note 61: "still wears
 * borders") is gone with the gap that made it necessary; nothing about the
 * chosen state is restated here.
 *
 * What this call site adds now is NOTHING but its links. It used to pass a
 * "soft on-canvas shadow" — `shadow-[0_1px_8px_rgb(0_0_0/0.04)]`, the very
 * string founder note 16b struck off the table pages ("the toolbar buttons,
 * the search field and the table surface itself must be flat") and the very
 * string CONTROL_TRIGGER_ON_CANVAS's note calls out as wrong twice over: it
 * was the last raised object on a flat page, and it was a HARDCODED BLACK,
 * a decorative colour owing nothing to the org tokens, so it stayed the same
 * grey smudge on every branded office and in both palettes. This switch
 * stands in the CHEQUES LIST header, which is exactly a table page, so it
 * was the one call site still carrying it. What separates the track from the
 * canvas is what separates every other plane here: the runtime --card fill
 * on the warm --canvas, which each office repaints for free.
 *
 * The inset is the primitive's own, re-measured for note
 * 62's second pass: the track is h-11 = 44px with a `p-1` (4px) lane, the
 * items stretch to 44 − 4 − 4 = 36px, so the chosen ink fill floats with 4px
 * of track showing on every side — and on a coarse pointer the track's own
 * h-13 (52px) keeps the same 4px lane around a 44px touch target. The p-1.5
 * override this file used to carry put a 6px lane here while every other
 * switcher kept 4, which is exactly the drift the founder queried.
 *
 * Each item is a real <a>, not a button, because each view is a URL an office
 * can bookmark, middle-click and hand to a colleague — so the current one is
 * marked `aria-current="page"`, which is what a screen reader wants from a
 * pair of links, rather than the `aria-pressed` a toggle button would carry.
 */
export const ChequeViewTabs = async ({ active }: { active: "list" | "calendar" }) => {
  const t = await getTranslations("property.cheques")

  return (
    <Segmented aria-label={t("viewLabel")}>
      {/* prefetch (note 55): the other view is the single most likely next
          click on this page, and it is a different route segment — warming
          its shell means the first click lands on that view's own skeleton
          instantly instead of waiting out a cold fetch. */}
      <SegmentedItem asChild>
        <Link
          href="/cheques"
          prefetch
          aria-current={active === "list" ? "page" : undefined}
        >
          <ListIcon aria-hidden />
          {t("viewList")}
        </Link>
      </SegmentedItem>
      <SegmentedItem asChild>
        <Link
          href="/cheques/calendar"
          prefetch
          aria-current={active === "calendar" ? "page" : undefined}
        >
          <CalendarDaysIcon aria-hidden />
          {t("viewCalendar")}
        </Link>
      </SegmentedItem>
    </Segmented>
  )
}
