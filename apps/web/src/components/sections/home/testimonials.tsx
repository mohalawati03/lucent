import { getTranslations } from "next-intl/server"

import { Parallax } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { SectionHeading } from "@/components/shared/section-heading"

/* The durations are tied to the card metrics below: each half of a track
   holds twelve cards, so a half is 12 x (card + gutter) wide — 5568px at
   >=640px. The old 320px card ran its half in 150s/126s (27.5 / 32.8 px
   per second); these durations reproduce those exact speeds on the wider
   card, so the rows read at the same calm pace they always did. */
const ROWS: { keys: string[]; reverse: boolean; duration: string }[] = [
  { keys: ["t1", "t2", "t3", "t4"], reverse: false, duration: "202s" },
  { keys: ["t5", "t6", "t7", "t8"], reverse: true, duration: "170s" },
]

function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
}

/**
 * Two counter-flowing rows of voices, edge-faded, paused on hover — the
 * same seamless marquee mechanics as the system strip. Cards are glass;
 * avatars are initials in ice (no stock faces). Screen readers get the
 * quotes as a plain list; the moving copy is decorative.
 *
 * The card is sized around the QUOTE: a 27rem card with 2.25rem of padding
 * leaves a ~23rem measure, which lands the longest testimonial on three
 * lines instead of four and gives every quote a full 2rem of air before the
 * attribution. Below 640px it steps down to 21rem so the card still clears
 * a 390px viewport with the marquee's edge fade intact.
 */
export async function HomeTestimonials() {
  const t = await getTranslations("home.testimonials")

  const card = (key: string, instance: number) => (
    <figure
      key={`${key}-${instance}`}
      className="glass me-5 flex w-[17rem] shrink-0 flex-col justify-between gap-6 rounded-2xl p-6 sm:me-8 sm:w-[27rem] sm:gap-8 sm:p-9"
    >
      <blockquote className="text-muted-foreground text-[0.9375rem] leading-[1.8] sm:text-base">
        “{t(`items.${key}.quote`)}”
      </blockquote>
      <figcaption className="flex items-center gap-3.5">
        <span
          className="bg-ice-veil text-ice flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-medium sm:size-11 sm:text-[0.8125rem]"
          aria-hidden="true"
        >
          {initials(t(`items.${key}.name`))}
        </span>
        <span>
          <span className="block text-sm font-medium sm:text-[0.9375rem]">
            {t(`items.${key}.name`)}
          </span>
          <span className="text-muted-foreground block text-xs sm:text-sm">
            {t(`items.${key}.role`)}
          </span>
        </span>
      </figcaption>
    </figure>
  )

  return (
    <section className="overflow-hidden py-24 sm:py-32">
      <Parallax y={12}>
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <Reveal>
          <SectionHeading title={t("title")} lede={t("lede")} align="center" />
        </Reveal>

        <div className="sr-only">
          {ROWS.flatMap((row) => row.keys).map((key) => (
            <p key={key}>
              “{t(`items.${key}.quote`)}” {t(`items.${key}.name`)},{" "}
              {t(`items.${key}.role`)}
            </p>
          ))}
        </div>
      </div>

      {/* the rows run edge to edge; each half of the track holds the four
          quotes three times (~5570px) so it outspans even ultrawide
          viewports, and the track translates by exactly one half — the
          loop can never show a seam */}
      <div className="mt-16 flex w-full flex-col gap-6 sm:gap-8" aria-hidden="true">
        {ROWS.map((row, i) => (
          <div key={i} className="marquee">
            <div
              className={`marquee-track ${row.reverse ? "marquee-track-reverse" : ""}`}
              style={{ "--marquee-duration": row.duration } as React.CSSProperties}
            >
              <div className="flex shrink-0">
                {[...row.keys, ...row.keys, ...row.keys].map((key, idx) => card(key, idx))}
              </div>
              <div className="flex shrink-0">
                {[...row.keys, ...row.keys, ...row.keys].map((key, idx) => card(key, idx))}
              </div>
            </div>
          </div>
        ))}
      </div>
      </Parallax>
    </section>
  )
}
