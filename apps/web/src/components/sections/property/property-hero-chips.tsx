import {
  Building2,
  Compass,
  CreditCard,
  FileText,
  Home,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react"

/*
 * SEVEN PILLS ON TWO ORBITS around the platform headline — who the system is
 * for and what it holds. Pills ONLY, at the founder's call: the little
 * description cards that used to open on hover are gone, and with them every
 * scrap of client-side state this component carried — no rotation clock, no
 * hover holds, no measured card placement. What remains is presentational and
 * renders on the server; the motion is one shared CSS keyframe block
 * (orbit-travel in globals.css) whose radii are per-ring custom properties.
 *
 * FOURTH WIDENING, and the vertical one this time: with the cards gone
 * nothing can clip against the hero's edges, so the rings push right out to
 * the frame — the outer one grazes the viewport sides at the widest point of
 * its lap and rises nearly to the hero's own top. The hero grew a step taller
 * (property-hero.tsx) to give the vertical radius room to be real.
 */
type RingName = "inner" | "outer"
const RINGS: Record<RingName, { orx: string; ory: string; period: number; count: number }> = {
  inner: { orx: "min(48rem, 38vw)", ory: "16rem", period: 115, count: 3 },
  outer: { orx: "min(66rem, 49vw)", ory: "23rem", period: 165, count: 4 },
}

const CHIPS: { key: string; icon: LucideIcon; ring: RingName; slot: number }[] = [
  { key: "owners", icon: Wallet, ring: "outer", slot: 0 },
  { key: "tenants", icon: Home, ring: "outer", slot: 1 },
  { key: "rent", icon: CreditCard, ring: "outer", slot: 2 },
  { key: "maintenance", icon: Wrench, ring: "outer", slot: 3 },
  { key: "managers", icon: Compass, ring: "inner", slot: 0 },
  { key: "units", icon: Building2, ring: "inner", slot: 1 },
  { key: "statements", icon: FileText, ring: "inner", slot: 2 },
]

export type PropertyChipLabels = Record<string, { title: string }>

export function PropertyHeroChips({ labels }: { labels: PropertyChipLabels }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {CHIPS.map(({ key, icon: Icon, ring, slot }) => {
        const label = labels[key]
        if (!label) return null
        return (
          <div
            key={key}
            className="absolute start-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 lg:block rtl:translate-x-1/2"
          >
            <div
              className="orbit-chip"
              style={
                {
                  "--orx": RINGS[ring].orx,
                  "--ory": RINGS[ring].ory,
                  "--orbit-duration": `${RINGS[ring].period}s`,
                  "--orbit-delay": `-${((slot / RINGS[ring].count) * RINGS[ring].period).toFixed(1)}s`,
                } as React.CSSProperties
              }
            >
              <span className="glass text-muted-foreground flex items-center gap-2 rounded-full px-4 py-2">
                <Icon className="text-ice size-4" aria-hidden="true" />
                <span className="text-sm whitespace-nowrap">{label.title}</span>
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}
