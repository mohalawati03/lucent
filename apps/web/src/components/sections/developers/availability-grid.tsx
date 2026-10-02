"use client"

import * as React from "react"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

/*
 * The availability grid on the developer's phone — the picture the Oct 2026
 * spec says sells the product: ten floors, five flats a floor, every flat
 * available, reserved or sold, in Sage, Amber and Rust. It is drawn in Arabic
 * in both languages of the site (the developer's screen is Arabic), so its
 * words live here rather than in the messages files.
 *
 * Every few seconds a change arrives — from the developer, from the office —
 * and lands in place: the flat changes colour with a soft pulse, and the line
 * that says who changed what joins the top of the list. Breathing, not
 * travelling; and still, under reduced motion.
 */

type Status = "available" | "reserved" | "sold"

const COLOURS: Record<Status, { cell: string; dot: string }> = {
  available: { cell: "bg-[#587c69] text-white", dot: "bg-[#5f8471]" },
  reserved: { cell: "bg-[#b0904f] text-[#1c2229]", dot: "bg-[#b0904f]" },
  sold: { cell: "bg-[#a0625a] text-white", dot: "bg-[#a5675c]" },
}

const AR = {
  office: "شركة المنارة لإدارة الأملاك",
  building: "برج الريّان",
  meta: "50 وحدة · 10 طوابق",
  status: { available: "متاح", reserved: "محجوز", sold: "مباع" } as Record<Status, string>,
  updates: "آخر التحديثات",
  developer: "المطوّر",
  officeShort: "المكتب",
  flat: (unit: string) => `الشقة ${unit}`,
  now: "الآن",
  minute: "قبل دقيقة",
  twoMinutes: "قبل دقيقتين",
}

/* floor 10 at the top, as a building stands; A available, R reserved, S sold.
   Flat 304 is sold — the one from the story. */
const PATTERN: Record<number, string> = {
  10: "AAARA",
  9: "AASAA",
  8: "ARAAS",
  7: "SAAAR",
  6: "ASRAA",
  5: "SASAR",
  4: "SSARS",
  3: "SSSSA",
  2: "SSRSS",
  1: "SSSSS",
}
const FLOORS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
const CODE: Record<string, Status> = { A: "available", R: "reserved", S: "sold" }
const unitOf = (floor: number, index: number) => `${floor}${String(index + 1).padStart(2, "0")}`

const INITIAL: Record<string, Status> = Object.fromEntries(
  FLOORS.flatMap((floor) =>
    PATTERN[floor].split("").map((code, index) => [unitOf(floor, index), CODE[code]])
  )
)

type Entry = { unit: string; from: Status; to: Status; who: string; when: string }

/* what was already on the list when the visitor arrived */
const HISTORY: Entry[] = [
  { unit: "705", from: "available", to: "reserved", who: AR.officeShort, when: "اليوم 10:24" },
  { unit: "304", from: "available", to: "sold", who: AR.developer, when: "قبل 3 أيام" },
]

/* what arrives while the visitor watches */
const EVENTS: Omit<Entry, "when">[] = [
  { unit: "803", from: "available", to: "reserved", who: AR.developer },
  { unit: "902", from: "available", to: "sold", who: AR.officeShort },
  { unit: "705", from: "reserved", to: "sold", who: AR.developer },
]
const AGES = [AR.now, AR.minute, AR.twoMinutes]

export function AvailabilityGrid() {
  const reduced = useReducedMotionSafe()
  // how many of EVENTS have arrived; two extra ticks hold the full picture
  // before it starts again
  const [step, setStep] = React.useState(0)

  React.useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => setStep((s) => (s + 1) % (EVENTS.length + 3)), 2600)
    return () => window.clearInterval(id)
  }, [reduced])

  const arrived = reduced ? 0 : Math.min(step, EVENTS.length)
  const statuses = { ...INITIAL }
  for (const event of EVENTS.slice(0, arrived)) statuses[event.unit] = event.to
  const recent: Entry[] = EVENTS.slice(0, arrived)
    .reverse()
    .map((event, index) => ({ ...event, when: AGES[index] ?? AGES[AGES.length - 1] }))
  const log = [...recent, ...HISTORY].slice(0, 3)
  const latest = arrived > 0 ? EVENTS[arrived - 1].unit : null

  const counts = { available: 0, reserved: 0, sold: 0 }
  for (const status of Object.values(statuses)) counts[status] += 1

  return (
    <div dir="rtl" lang="ar" aria-hidden="true" className="px-4 pt-11 pb-5 font-[family-name:var(--font-arabic)]">
      <p className="text-[0.7rem] text-[#4e6a82]">{AR.office}</p>
      <p className="mt-0.5 text-lg font-medium">{AR.building}</p>
      <p className="text-[0.7rem] text-[#4e6a82]">{AR.meta}</p>

      <div className="mt-3 flex gap-3 text-[0.68rem]">
        {(["available", "reserved", "sold"] as const).map((status) => (
          <span key={status} className="flex items-center gap-1">
            <span className={cn("size-2 rounded-full", COLOURS[status].dot)} />
            {AR.status[status]}
            <span className="text-[#4e6a82]">{counts[status]}</span>
          </span>
        ))}
      </div>

      <div className="mt-3 space-y-1">
        {FLOORS.map((floor) => (
          <div key={floor} className="flex items-center gap-1">
            <span className="w-6 shrink-0 text-[0.6rem] text-[#4e6a82]">ط{floor}</span>
            {PATTERN[floor].split("").map((_, index) => {
              const unit = unitOf(floor, index)
              const status = statuses[unit]
              return (
                <span
                  key={unit === latest ? `${unit}-${arrived}` : unit}
                  className={cn(
                    "flex h-7 flex-1 items-center justify-center rounded-[0.4rem] text-[0.62rem] font-semibold transition-colors duration-700",
                    COLOURS[status].cell,
                    unit === "304" && "ring-2 ring-[#1c2229]/70 ring-offset-1 ring-offset-[#f5f1ea]",
                    unit === latest && "availability-pulse"
                  )}
                >
                  {unit}
                </span>
              )
            })}
          </div>
        ))}
      </div>

      <p className="mt-4 text-[0.7rem] font-medium">{AR.updates}</p>
      <ul className="mt-1.5 space-y-1.5">
        {log.map((entry) => (
          <li
            key={`${entry.unit}-${entry.to}-${entry.when}`}
            className="availability-entry flex items-center justify-between gap-2 rounded-lg bg-white/70 px-2.5 py-1.5 text-[0.65rem]"
          >
            <span className="flex items-center gap-1.5">
              <span className="font-medium">{AR.flat(entry.unit)}</span>
              <span className="text-[#4e6a82]">
                {AR.status[entry.from]} ← {AR.status[entry.to]}
              </span>
              <span className={cn("size-1.5 rounded-full", COLOURS[entry.to].dot)} />
            </span>
            <span className="text-[#4e6a82]">
              {entry.who} · {entry.when}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
