import { Clock, Globe, Languages, ScrollText } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { Section } from "@/components/shared/section"

const POINTS = [
  { key: "p1", icon: Clock },
  { key: "p2", icon: ScrollText },
  { key: "p3", icon: Languages },
] as const

/**
 * Where the company is, and why that is the point rather than a detail.
 *
 * The claim this section makes is the one a Gulf office cannot check from a
 * feature list: that cheques, attestation and two equal languages are the
 * spine of the thing and not a localisation pass over software built for
 * somewhere else. It closes the about page, after the letter and the method,
 * because it is the part that only makes sense once a reader knows who is
 * saying it.
 */
export async function AboutGulf() {
  const t = await getTranslations("about.gulf")

  return (
    <Section>
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-20">
        <Reveal>
          <p className="text-eyebrow text-lumen">{t("eyebrow")}</p>
          <h2 className="text-h2 mt-4">{t("title")}</h2>

          {/* THE WORLD, ORBITING OMAN: the Gulf neighbours on the inner
              rings and the wider world on the outer one — the founder's
              point that the platform is built FOR the Gulf but not ONLY for
              it. Radii sized so the outermost lap clears the heading above:
              the whole instrument lives inside its own box. */}
          {/* ON THE PHONE TOO (founder: "the orbiting Oman center thingy is not
    there") - the rings were desktop-only because 13rem of radius is 416px
    of diameter. The radii are container variables now: a phone flies the
    same formation at 9rem and lg restores the original numbers, so no
    chip, ring or duration is duplicated. */}
          <div
            aria-hidden="true"
            /* overflow-x-clip: the outer ring's orbiting chips (icon + nowrap
               label) can lap ~70px past ±--ring3, which on a 390px viewport
               exceeds the section's half-width and would drag page-level
               horizontal scroll. The instrument is decoration - clipping the
               lap's far edge is invisible; a sideways-scrolling page is not. */
            className="relative mx-auto mt-14 h-[19.5rem] w-full overflow-x-clip [--ring1:4.6rem] [--ring2:7.2rem] [--ring3:9rem] lg:mt-20 lg:h-[26rem] lg:[--ring1:6.5rem] lg:[--ring2:10.5rem] lg:[--ring3:13rem]"
          >
            {["--ring1", "--ring2", "--ring3"].map((ring) => (
              <span
                key={ring}
                className="border-ice-line/60 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border"
                style={{ width: `calc(var(${ring}) * 2)`, height: `calc(var(${ring}) * 2)` }}
              />
            ))}
            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
              <span className="bg-lumen block size-3 rounded-full" />
              <span className="bg-lumen/40 absolute inset-0 animate-ping rounded-full [animation-duration:3.2s] motion-reduce:animate-none" />
              <span className="text-foreground absolute top-full left-1/2 mt-2 -translate-x-1/2 text-xs font-semibold whitespace-nowrap">
                {t("radar.city")}
              </span>
            </span>
            {(
              [
                ["bh", "var(--ring1)", 44, 0, 3],
                ["qa", "var(--ring1)", 44, 1, 3],
                ["kw", "var(--ring1)", 44, 2, 3],
                ["sa", "var(--ring2)", 64, 0, 2],
                ["ae", "var(--ring2)", 64, 1, 2],
              ] as const
            ).map(([code, radius, period, slot, count]) => (
              <span
                key={code}
                className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
              >
                <span
                  className="orbit-chip block"
                  style={
                    {
                      "--orx": radius,
                      "--ory": radius,
                      "--orbit-duration": `${period}s`,
                      "--orbit-delay": `-${((slot / count) * period).toFixed(1)}s`,
                    } as React.CSSProperties
                  }
                >
                  <span className="bg-ice-veil text-muted-foreground block rounded-full px-3 py-1 text-xs whitespace-nowrap">
                    {t(`orbit.${code}`)}
                  </span>
                </span>
              </span>
            ))}
            {/* THE WORLD RING: one chip, not a country list — three random
                capitals said "some other places"; this says the reach is not
                a list at all. It carries the globe glyph and orbits alone,
                slow, on the outermost path. */}
            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
              <span
                className="orbit-chip block"
                style={
                  {
                    "--orx": "var(--ring3)",
                    "--ory": "var(--ring3)",
                    "--orbit-duration": "96s",
                    "--orbit-delay": "-24s",
                  } as React.CSSProperties
                }
              >
                <span className="bg-lumen text-[var(--lumen-contrast)] flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap">
                  <Globe className="size-3" aria-hidden="true" />
                  {t("orbit.world")}
                </span>
              </span>
            </span>
          </div>
        </Reveal>

        <div>
          <Reveal>
            <p className="text-lede text-muted-foreground leading-relaxed text-pretty">
              {t("body")}
            </p>
          </Reveal>

          <StaggerGroup stagger={0.1} className="mt-12 grid gap-8">
            {POINTS.map(({ key, icon: Icon }) => (
              <StaggerItem key={key}>
                <div className="flex gap-5">
                  <span
                    className="bg-ice-veil text-ice flex size-11 shrink-0 items-center justify-center rounded-xl"
                    aria-hidden="true"
                  >
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <h3 className="font-heading text-lg font-medium">
                      {t(`points.${key}.title`)}
                    </h3>
                    <p className="text-muted-foreground mt-2 leading-relaxed text-pretty">
                      {t(`points.${key}.body`)}
                    </p>
                  </div>
                </div>
              </StaggerItem>
            ))}
          </StaggerGroup>
        </div>
      </div>
    </Section>
  )
}
