import { getTranslations } from "next-intl/server"

/**
 * The trust strip under the hero — a quiet band of property-company wordmarks
 * gliding past on the seamless marquee, in the muted single-color style of
 * the classic logo cloud. PLACEHOLDER BRANDS: these are fictional
 * companies awaiting the real founding partners' names and logos — never
 * ship real third-party logos without their consent. Each wordmark gets its
 * own type treatment and a small geometric glyph so the row reads as a
 * collection of distinct identities, not a list.
 */
const BRANDS: { name: string; wordmark: string; glyph: string }[] = [
  {
    name: "Al Noor Properties",
    wordmark: "text-sm font-medium tracking-[0.22em] uppercase",
    glyph: "size-2 rounded-full bg-current",
  },
  {
    name: "Horizon Estates",
    wordmark: "font-heading text-lg font-light",
    glyph: "size-2 rotate-45 bg-current",
  },
  {
    name: "CedarGate Living",
    wordmark: "text-base font-semibold tracking-tight",
    glyph: "h-3 w-1 rounded-full bg-current",
  },
  {
    name: "أملاك الخليج",
    wordmark: "font-heading text-lg",
    glyph: "size-2 rounded-[2px] bg-current",
  },
  {
    name: "BLOOMFIELD",
    wordmark: "text-sm font-light tracking-[0.34em]",
    glyph: "size-2 rounded-full border border-current",
  },
  {
    name: "Atlas Property Group",
    wordmark: "text-base font-medium",
    glyph: "size-2 rotate-45 border border-current",
  },
  {
    name: "دار السكون العقارية",
    wordmark: "font-heading text-lg font-light",
    glyph: "size-2 rounded-full bg-current",
  },
]

export async function TrustedBy() {
  const t = await getTranslations("home.trustedBy")

  /* each half carries the wordmarks four times so it outspans any viewport
     — twice measured ~3.2k px and three times ~4.8k px, and a 5120px
     ultrawide could still catch the wrap of either as an empty gap. Four
     sets put the half near ~6.4k px, comfortably past 5120 even with font
     metric drift. The half-width translate loop can never show a seam once
     the half is wider than the widest screen. */
  const row = (
    <div className="flex shrink-0 items-center">
      {[...BRANDS, ...BRANDS, ...BRANDS, ...BRANDS].map((brand, index) => (
        <span
          key={`${brand.name}-${index}`}
          /* /90, not /70: at 70% this resolved to #76899B on the ice page —
             3.29:1, under the 4.5 gate, and the names read as ghosts. The
             opacity is the only thing raised; the marquee's content is the
             founder's and is untouched. */
          className="text-muted-foreground/90 hover:text-foreground me-16 flex items-center gap-2.5 whitespace-nowrap transition-colors duration-300"
        >
          <span aria-hidden="true" className={brand.glyph} />
          <span className={brand.wordmark}>{brand.name}</span>
        </span>
      ))}
    </div>
  )

  return (
    <section className="py-10">
      <p className="text-eyebrow text-lumen/80 text-center">{t("label")}</p>
      <p className="sr-only">{BRANDS.map((brand) => brand.name).join(" · ")}</p>
      <div className="marquee mt-7" aria-hidden="true">
        {/* 92s, not the 46s default: the half grew from two sets of names to
            four, and the loop's period must grow with it (× 2) for the
            wordmarks to glide past at the same ~70 px/s they always did */}
        <div
          className="marquee-track"
          style={{ "--marquee-duration": "92s" } as React.CSSProperties}
        >
          {row}
          {row}
        </div>
      </div>
    </section>
  )
}
