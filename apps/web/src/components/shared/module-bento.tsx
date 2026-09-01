import Image from "next/image"
import {
  CreditCard,
  FileText,
  LayoutDashboard,
  KeyRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react"
import { getTranslations } from "next-intl/server"

import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"

/*
 * ─────────────────────────────────────────────────────────────────────────
 * THE MODULE BENTO — one composition, used by both pages
 *
 * The home page and the platform page were each running their own bento, in
 * their own shapes, with their own copy. They are the same claim made twice,
 * so they are now the same component: this one. A page brings its own heading
 * and whatever it wants to put underneath; the grid itself is shared, which
 * is the only way the two can be relied on to stay identical.
 *
 * FIVE CELLS, FOUR COLUMNS, TWO ROWS, and every column sums to two:
 *
 *      ┌───────────────────────┬─────────┬─────────┐  row 1
 *      │  dashboard   (2 x 1)  │         │ cheques │
 *      ├───────────────────────┤ land-   ├─────────┤
 *      │  reports     (2 x 1)  │ lords   │ tenants │  row 2
 *      └───────────────────────┴─(1 x 2)─┴─────────┘
 *
 * Nothing is auto-placed — each cell names its column and row, so the grid
 * closing on itself is arithmetic rather than luck — and `auto-rows-fr` makes
 * the two rows equal, so the tall cell is exactly twice a small one plus the
 * gap. Five cells, four shapes: two wide, one tall, two upright.
 *
 * A CARD IS A HEADLINE AND ONE LINE. It used to be a headline, a rule, a
 * sentence and a list of four bullet points with an icon on each, which is a
 * great deal of type for something a visitor reads in passing. The lists are
 * gone. What is left is deliberately large: the mark at the top, the module's
 * name at heading size, and a single line saying what it does.
 *
 * A card reads top to bottom in three beats: the mark and the module's name
 * together on one line, the sentence under them, and a tag on the floor
 * carrying one concrete thing the module does. The tag is what takes up the
 * slack — `mt-auto` drops it to the foot of whatever height the cell ends up
 * with — so the tall cell, which has twice the height of the ones beside it
 * and exactly the same content, ends up composed rather than half empty.
 *
 * TABLET AND PHONE. At `sm` the four-column placement switches off and two
 * columns take over: the two wide cells and the upright tenant cell each run
 * full width, landlords and cheques pair up, and no cell is ever left alone
 * in a half-row. On a phone it is one column at natural heights, so a hole is
 * not possible.
 * ─────────────────────────────────────────────────────────────────────────
 */

/*
 * ─────────────────────────────────────────────────────────────────────────
 * THE HOVER PHOTOGRAPH
 *
 * At rest every card is the glass tile it has always been. Point at one on a
 * device that has a pointer and a photograph of what that module is actually
 * about fades up inside it, darkened, and the card's type turns white.
 * Nothing else moves but the card's own 3px lift: cards are not links and
 * take no ring.
 *
 * THE SCRIM IS MEASURED, NOT GUESSED. Each `scrim` is the alpha of the
 * ink-blue wash (`oklch(0.16 0.02 255)`) over that one photograph, found by
 * compositing the shipped JPEG against it, converting to WCAG relative
 * luminance, and sliding a 16px window — a glyph-sized region — across the
 * whole cover-scaled frame to find its BRIGHTEST patch, not its average. The
 * model was then checked against the browser on real composited pixels, over
 * each card's padding box. Those rendered ratios, which are the ones that
 * ship, against white:
 *
 *   dashboard 5.67:1 (0.58) · landlords 5.09:1 (0.59) · cheques 5.16:1 (0.60)
 *   tenants   5.09:1 (0.48) · reports   7.80:1 (0.55)
 *
 * All five clear the 4.5:1 body-text gate with margin. Swapping in the
 * office's own photograph means re-running that measurement and adjusting the
 * one `scrim` number beside it; nothing else changes.
 *
 * The photographs are below the fold, so they are lazy — and they live inside
 * a container that only exists under `@media (hover: hover)`, so a phone,
 * which can never show them, never spends a byte on them either.
 * ─────────────────────────────────────────────────────────────────────────
 */
type Shot = {
  src: string
  width: number
  height: number
  /** the measured ink-blue scrim alpha for THIS photograph — see above */
  scrim: number
  sizes: string
}

/** The grid caps at max-w-6xl: a two-column cell is ~34rem, a single ~17rem. */
const SIZES_WIDE = "(min-width: 1024px) 34rem, (min-width: 640px) 50vw, 100vw"
const SIZES_SINGLE = "(min-width: 1024px) 17rem, (min-width: 640px) 50vw, 100vw"

type Cell = {
  key: string
  icon: LucideIcon
  shot: Shot
  /** placement, and the type scale that goes with the shape */
  span: string
  wide?: boolean
}

/**
 * ATTRIBUTION — every frame is free-licence stock, recorded so the office can
 * drop in its own photography and know exactly what it replaced.
 *
 *   dashboard  Muttrah Corniche at dusk from above — Anfal Shamsudeen,
 *              unsplash.com/photos/n8MmkmHcR3Y, Unsplash Licence
 *   cheques    a pen on a cheque's guilloche — Money Knack,
 *              unsplash.com/photos/E0sZxhBH8Ck, Unsplash Licence
 *   tenants    keys left in a tenant's own door — Amol Tyagi,
 *              unsplash.com/photos/0juktkOTkpU, Unsplash Licence
 *   reports    printed statements on a desk — Kelly Sikkema,
 *              unsplash.com/photos/tQQ4BwN_UFs, Unsplash Licence
 *
 *   landlords  PROVENANCE NOT ON FILE. Cropped upright from
 *              `public/images/muttrah-corniche-muscat-oman.jpg`, which
 *              arrived with the site and carries no attribution anywhere in
 *              the repo. It is the one image here whose licence has not been
 *              verified from source; confirm or replace it before launch.
 */
const CELLS: Cell[] = [
  {
    key: "dashboard",
    icon: LayoutDashboard,
    shot: { src: "/images/modules/dashboard.jpg", width: 1200, height: 920, scrim: 0.58, sizes: SIZES_WIDE },
    span: "sm:col-span-2 lg:col-span-2 lg:col-start-1 lg:row-start-1",
    wide: true,
  },
  {
    key: "landlords",
    icon: UsersRound,
    shot: { src: "/images/modules/landlords.jpg", width: 640, height: 1164, scrim: 0.59, sizes: SIZES_SINGLE },
    span: "lg:col-start-3 lg:row-span-2 lg:row-start-1",
    wide: true,
  },
  {
    key: "cheques",
    icon: CreditCard,
    shot: { src: "/images/modules/cheques.jpg", width: 700, height: 540, scrim: 0.6, sizes: SIZES_SINGLE },
    span: "lg:col-start-4 lg:row-start-1",
  },
  {
    key: "reports",
    icon: FileText,
    shot: { src: "/images/modules/reports.jpg", width: 1200, height: 460, scrim: 0.55, sizes: SIZES_WIDE },
    span: "sm:col-span-2 lg:col-span-2 lg:col-start-1 lg:row-start-2",
    wide: true,
  },
  {
    key: "tenants",
    icon: KeyRound,
    shot: { src: "/images/modules/tenants.jpg", width: 700, height: 540, scrim: 0.48, sizes: SIZES_SINGLE },
    /* full width at sm so it is never the one cell left alone in a half-row */
    span: "sm:col-span-2 lg:col-span-1 lg:col-start-4 lg:row-start-2",
  },
]

/**
 * The photograph a card wears on hover, with its measured scrim on top.
 * `aria-hidden` with an empty alt on purpose: it decorates type that already
 * says everything. First in the DOM and absolutely positioned, so every
 * following positioned element paints over it without needing a z-index.
 */
function HoverShot({ shot }: { shot: Shot }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 hidden opacity-0 transition-opacity duration-250 ease-out motion-reduce:transition-none [@media(hover:hover)]:block [@media(hover:hover)]:group-hover:opacity-100"
    >
      <Image
        src={shot.src}
        alt=""
        width={shot.width}
        height={shot.height}
        sizes={shot.sizes}
        loading="lazy"
        className="h-full w-full object-cover"
      />
      <div
        className="absolute inset-0"
        style={{ background: `oklch(0.16 0.02 255 / ${shot.scrim})` }}
      />
    </div>
  )
}

/** Type turns white as the photograph arrives, in step with it. */
const ON_SHOT_TEXT =
  "transition-colors duration-250 motion-reduce:transition-none [@media(hover:hover)]:group-hover:text-white"
/** Icon chips trade their ice tint for a plate of light on the photograph. */
const ON_SHOT_CHIP =
  "transition-colors duration-250 motion-reduce:transition-none [@media(hover:hover)]:group-hover:bg-white/15 [@media(hover:hover)]:group-hover:text-white"
/** Every cell is the same glass tile: no ring, no border light, a 3px lift. */
const CARD =
  "glass group relative flex h-full flex-col overflow-hidden rounded-2xl p-8 transition-transform duration-250 hover:-translate-y-[3px]"

/**
 * The modules, as a bento of five. Shared by the home page and the platform
 * page so the two cannot drift apart — both read `home.portfolio.modules`,
 * which is the one place this copy lives.
 */
export async function ModuleBento() {
  const t = await getTranslations("home.portfolio")

  return (
    <StaggerGroup
      stagger={0.06}
      className="mt-16 grid gap-5 sm:grid-cols-2 lg:auto-rows-fr lg:grid-cols-4"
    >
      {CELLS.map(({ key, icon: Icon, shot, span, wide }) => (
        <StaggerItem key={key} preset="lucent" className={span}>
          <div className={CARD}>
            <HoverShot shot={shot} />

            {/* MARK AND NAME, SHOULDER TO SHOULDER, at the head of the card —
                the two together are the thing being named, so they read as one
                line rather than a badge with a caption under it. */}
            <div className="relative flex items-center gap-4">
              <span
                className={`bg-ice-veil text-ice card-float flex size-14 shrink-0 items-center justify-center rounded-xl ${ON_SHOT_CHIP}`}
                style={{ "--float-delay": `-${key.length * 0.4}s` } as React.CSSProperties}
                aria-hidden="true"
              >
                <Icon className="size-7" />
              </span>
              <h3 className={`${wide ? "text-h2" : "text-h3"} ${ON_SHOT_TEXT}`}>
                {t(`modules.${key}.title`)}
              </h3>
            </div>

            <p
              className={`text-muted-foreground relative mt-5 text-base leading-relaxed text-pretty ${ON_SHOT_TEXT}`}
            >
              {t(`modules.${key}.body`)}
            </p>

            {/* THE TAG, on the floor. One concrete thing the module does, in
                its own words — the card's claim made specific. mt-auto puts it
                at the foot of whatever height the cell ends up with, so it is
                also what takes up the slack in the taller cells. rounded-xl
                rather than a full pill: at this size a capsule read as a
                button, and nothing in this grid is clickable. */}
            <span className="relative mt-auto pt-8">
              <span
                className={`border-ice-line/70 text-muted-foreground inline-flex rounded-xl border px-4 py-2 text-sm ${ON_SHOT_TEXT}`}
              >
                {t(`modules.${key}.points.p1`)}
              </span>
            </span>
          </div>
        </StaggerItem>
      ))}
    </StaggerGroup>
  )
}
