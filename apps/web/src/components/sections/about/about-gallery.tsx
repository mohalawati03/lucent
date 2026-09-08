import { getTranslations } from "next-intl/server"

import { Parallax } from "@/components/motion/parallax"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { FramedImage } from "@/components/shared/framed-image"
import { Section } from "@/components/shared/section"
import { cn } from "@/lib/utils"

const FRAMES = [
  { key: "c1", src: "/images/gallery-sketches.jpg", offset: "" },
  { key: "c2", src: "/images/gallery-muscat-coast.jpg", offset: "sm:mt-12" },
  { key: "c3", src: "/images/gallery-bilingual-desk.jpg", offset: "sm:mt-4" },
] as const

/**
 * Glimpses of the making — three framed moments drifting at slightly
 * different depths, each with one caption line. Placeholder frames for the
 * founder's real photography.
 */
export async function AboutGallery() {
  const t = await getTranslations("about.gallery")

  return (
    <Section>
      <StaggerGroup stagger={0.12}>
        <StaggerItem>
          <p className="text-eyebrow text-lumen text-center">{t("title")}</p>
        </StaggerItem>
        <div className="mt-12 grid gap-6 sm:grid-cols-3">
          {FRAMES.map(({ key, src, offset }, index) => (
            <StaggerItem key={key} className={cn(offset)}>
              <Parallax y={18 + index * 8} scaleFrom={1.02}>
                {/* a smooth, gentle elevation and nothing else — the founder
                    asked the shadow+fast-lift pair off: the added shadow made
                    the rise read as a pop, and the frame's own border already
                    ends the picture. 300ms so the photograph breathes up
                    rather than jumps — and perfectly still under reduced
                    motion */}
                <FramedImage
                  src={src}
                  /* empty on purpose: the visible caption below IS the
                     description, and alt={t(key)} made screen readers hear
                     every caption twice */
                  alt=""
                  width={1120}
                  height={1400}
                  sizes="(min-width: 640px) 33vw, 100vw"
                  className="transition-transform duration-300 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                />
              </Parallax>
              {/* plain caption, on purpose (round 6): the hover underline
                  added last round read as link dressing on something that
                  is not a link — these are photographs, they go nowhere.
                  The link-style hover line lives on the contact page's
                  email address now, where there IS a destination. */}
              <p className="text-muted-foreground mt-4 text-center text-sm leading-relaxed">
                {t(key)}
              </p>
            </StaggerItem>
          ))}
        </div>
      </StaggerGroup>
    </Section>
  )
}
