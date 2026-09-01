import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { CredoDemo, type CredoDemoKind } from "@/components/sections/home/credo-demos"
import { Section } from "@/components/shared/section"

const POINTS: { key: string; demo: CredoDemoKind }[] = [
  { key: "p1", demo: "language" },
  { key: "p2", demo: "ownership" },
  { key: "p3", demo: "lasting" },
]

/**
 * Three living tiles — each credo phrase sits under a small looping
 * vignette that acts it out: the two scripts trading places, locks closing
 * one by one, a structure rearranging without losing a piece. Calm glass,
 * no border effects; one quiet reveal for the row.
 */
export async function HomeCredo() {
  const t = await getTranslations("home.credo")

  return (
    <Section width="narrow">
      <Reveal>
        <h2 className="text-h2 text-center">{t("title")}</h2>
        <hr className="rule-shimmer rule-shimmer-animate mx-auto mt-10 w-24" aria-hidden="true" />
        {/* md, not sm: inside the narrow measure a 640px viewport gave each
            tile ~190px — the copy read one squeezed word per line. Small
            tablets stack; the three-across row waits for a real tablet. */}
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {POINTS.map(({ key, demo }) => (
            <div
              key={key}
              className="glass flex flex-col items-center gap-4 rounded-xl p-6 text-center transition-transform duration-250 hover:-translate-y-[3px]"
            >
              <CredoDemo kind={demo} />
              <p className="text-muted-foreground text-balance">{t(`points.${key}`)}</p>
            </div>
          ))}
        </div>
      </Reveal>
    </Section>
  )
}
