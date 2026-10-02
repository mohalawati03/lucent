import { getLocale, getTranslations } from "next-intl/server"

import { LucentWordmark } from "@/components/brand/logo"
import { WHATSAPP_HREF } from "@/components/chat/whatsapp"

import { JourneyBand } from "@/components/shared/journey-band"
import { Parallax } from "@/components/motion/parallax"
import { Reveal } from "@/components/motion/reveal"
import { OrbitalHeroSection } from "@/components/ui/orbital-hero-section"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { FooterRights } from "@/components/shared/footer-rights"
import { Button } from "@/components/ui/button"
import { company } from "@/content/company"
import { Link } from "@/i18n/navigation"

const footerLinkClass =
  /* the header nav's hover underline (nav-links.tsx), spoken here too: the
     line grows from the logical start under the link, mirrored in rtl —
     and wears bg-current (sitewide rule), so it matches the ice-soft the
     link's own text brightens to rather than bringing a second accent */
  "relative text-foreground/95 hover:text-ice-soft focus-visible:text-ice-soft transition-colors " +
  "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 " +
  "after:bg-current after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none " +
  "hover:after:scale-x-100 focus-visible:after:scale-x-100"

const footerMetaLinkClass =
  /* the same hover underline as the nav above, at the meta line's scale:
     a hairline rather than a half-unit, because the row is 12px type. It
     still wears bg-current, so it is the ink the text is already showing
     and never a second colour; inline-block gives the after: line a box to
     span inside running prose. */
  "relative inline-block text-foreground/90 hover:text-foreground focus-visible:text-foreground transition-colors " +
  "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 " +
  "after:bg-current after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none " +
  "hover:after:scale-x-100 focus-visible:after:scale-x-100"

/**
 * The footer is a journey: a full-width statement in enormous type, then a
 * descent from the page's own light through a violet dusk into the Lucent
 * night — a single aurora streak drifting in the dusk, stars fading in,
 * comets falling — until the footer links rest in the dark. Round 5
 * stripped the round-4 additions on the founder's verdict ("remove them,
 * they're so ugly, only keep the previous components"): the aurora
 * curtains, glow wash and cloud banks are gone for good — but that sweep
 * also took the ORIGINAL aurora ribbon, the first aurora band of the
 * footer-journey build, which the founder loved. Round 6 restores it
 * exactly as it first shipped. The content region is wrapped in the `dark`
 * token scope so it reads correctly from either theme; the gradient's
 * transparent top blends with whichever background the visitor arrives
 * from.
 */
export async function SiteFooter() {
  const t = await getTranslations("footer")
  const site = await getTranslations("site")
  const closing = await getTranslations("home.closing")
  /* the night's one action is the site's one action: book a demo */
  const closingCta = await getTranslations("common.closing")
  /* the contact line is written once, under contact.direct, and spoken both
     here and on the contact page — so the two surfaces can never drift */
  const direct = await getTranslations("contact.direct")
  const locale = await getLocale()

  const legalName = locale === "ar" ? company.legalNameAr : company.legalName

  const columns = [
    {
      heading: t("columns.product"),
      links: [
        { label: t("links.platform"), href: "/features" },
        { label: t("links.pricing"), href: "/pricing" },
        { label: t("links.bookDemo"), href: "/demo" },
        { label: t("links.demo"), href: "/live-demo" },
      ],
    },
    {
      heading: t("columns.company"),
      /* founder's order: Contact, then About, then FAQ */
      links: [
        { label: t("links.referral"), href: "/affiliate" },
        { label: t("links.contact"), href: "/contact" },
        { label: t("links.about"), href: "/about" },
        { label: t("links.faq"), href: "/faq" },
      ],
    },
    {
      heading: t("columns.legal"),
      links: [
        { label: t("links.terms"), href: "/legal/terms" },
        { label: t("links.privacy"), href: "/legal/privacy" },
        { label: t("links.refunds"), href: "/legal/refunds" },
        { label: t("links.sla"), href: "/legal/sla" },
        { label: t("links.acceptableUse"), href: "/legal/acceptable-use" },
        { label: t("links.dpa"), href: "/legal/dpa" },
      ],
    },
  ]

  return (
    <footer className="relative">
      {/* every page's ending begins the same way: the journey loop, then the
          descent into night. (The testimonials band that opened it is gone:
          the Oct 2026 spec allows no testimonials, logos or counts until real
          clients give them.) */}
      <JourneyBand />

      {/* The descent through dusk into night + the footer itself. The
          statement opens it — the enormous type IS the start of the fall.
          The band stands far taller than its content, with everything
          settled at the bottom: the .footer-night gradient carries the
          whole descent on its own, holding the first fifth of the band
          near the page's own light before the night gathers. */}
      <div className="footer-night relative flex min-h-[290svh] flex-col justify-end overflow-hidden">
        <div
          aria-hidden="true"
          data-idle-offscreen
          className="pointer-events-none absolute inset-0"
        >
          {/* the founder's orbital sky, fading in out of the dusk — and
              BOUNDED. The first cut stretched the canvas over the whole
              footer-night band, which at a laptop's 2x pixel ratio was ~19
              million fragments of additive glow per frame: the lag the
              founder reported. Three things pay it down, none of them
              visible: the canvas covers only the night zone of the band
              (the mask hid everything above that anyway), it draws
              at 1x (soft glows cannot alias), and the pointer steering is
              gone — the founder's own call, and with it goes a per-frame
              camera ease. The sky still drifts on its own clock. */}
          {/* full-bleed over the night zone: the star field spans the
              bottom ~2.9 viewports, which after the round-5 pull-back
              (spacer at 1.25x of the ORIGINAL height) is most of the
              descent. The sun keeps its ABSOLUTE seat near the journey's
              end (focus y 0.69 holds it about one viewport over the
              horizon). starCount is back down to ~900 — the founder's
              "overall lag" report; star cost scales linearly with the
              count and the shorter band no longer needs the density. */}
          <div className="absolute inset-x-0 bottom-0 h-[290svh] max-h-full [mask-image:linear-gradient(to_bottom,transparent,black_30%)]">
            <OrbitalHeroSection
              interactive={false}
              maxDpr={2}
              background="#0d1626"
              focus={[0.72, 0.69]}
              lead={0.05}
              glow={0.85}
              starCount={900}
              viewRadius={2.9}
              yearSeconds={24}
            />
          </div>

          {/* a single faint aurora streak high in the dusk — the original
              first aurora band, restored verbatim (round 6): ice hue 235,
              slow 17s drift with breathing opacity, screen-blended over
              the deepening dusk just before the full-dark star zone.
              Static under reduced motion (globals.css motion block). */}
          <div
            className="aurora-ribbon top-[42%] opacity-60"
            style={{ "--ribbon-hue": "235", "--ribbon-delay": "0s", "--ribbon-duration": "17s" } as React.CSSProperties}
          />

          <span
            className="comet start-[24%] top-[42%]"
            style={{ "--comet-delay": "2s", "--comet-duration": "17s" } as React.CSSProperties}
          />
          <span
            className="comet start-[68%] top-[54%]"
            style={{ "--comet-delay": "9s", "--comet-duration": "23s" } as React.CSSProperties}
          />
          <span
            className="comet start-[46%] top-[66%]"
            style={{ "--comet-delay": "15s", "--comet-duration": "29s" } as React.CSSProperties}
          />
          <span
            className="comet start-[10%] top-[50%]"
            style={{ "--comet-delay": "5s", "--comet-duration": "15s" } as React.CSSProperties}
          />
          <span
            className="comet start-[84%] top-[38%]"
            style={{ "--comet-delay": "12s", "--comet-duration": "21s" } as React.CSSProperties}
          />
          <span
            className="comet start-[34%] top-[74%]"
            style={{ "--comet-delay": "19s", "--comet-duration": "19s" } as React.CSSProperties}
          />
          <span
            className="comet start-[58%] top-[46%]"
            style={{ "--comet-delay": "24s", "--comet-duration": "25s" } as React.CSSProperties}
          />
          <span
            className="comet start-[16%] top-[34%]"
            style={{ "--comet-delay": "7s", "--comet-duration": "13s" } as React.CSSProperties}
          />
          <span
            className="comet start-[76%] top-[62%]"
            style={{ "--comet-delay": "11s", "--comet-duration": "27s" } as React.CSSProperties}
          />
          <span
            className="comet start-[40%] top-[42%]"
            style={{ "--comet-delay": "17s", "--comet-duration": "16s" } as React.CSSProperties}
          />
          <span
            className="comet start-[92%] top-[50%]"
            style={{ "--comet-delay": "21s", "--comet-duration": "22s" } as React.CSSProperties}
          />
          <span
            className="comet start-[4%] top-[64%]"
            style={{ "--comet-delay": "27s", "--comet-duration": "18s" } as React.CSSProperties}
          />
        </div>

        {/* the statement — enormous type at the top of the descent, resting
            on the very beginning of the night gradient */}
        <div className="relative px-4 pt-24 pb-12 text-center sm:px-6 sm:pt-32">
          <Parallax y={26}>
            <p className="font-heading mx-auto max-w-6xl text-[clamp(2.6rem,7.5vw,6.25rem)] leading-[1.08] font-extralight text-balance">
              {site("tagline")}
            </p>
          </Parallax>
          <Parallax y={12} className="text-muted-foreground mt-10 flex justify-center">
            <LucentWordmark />
          </Parallax>
        </div>

        {/* the open sky — round 5: "too much, make it only x1.25". The
            spacer is 1.25x of the ORIGINAL descent (300svh -> 375svh, and
            360svh -> 450svh at sm), not of last round's 1.75x stretch. */}
        <div className="h-[375svh] sm:h-[450svh]" />

        {/* the footer content, resting DIRECTLY on the night ground — the
            gradient veil that used to deepen this area read as a blurry
            gray film starting right at the words, and the founder ordered
            it gone. Round 5 found the SECOND veil ("ITS STILL THERE"): the
            .footer-horizon glow — an 18rem bottom radial of low-chroma
            light whose top edge began exactly at the link columns and
            composited as gray fog over near-black. Deleted (markup here,
            rule in globals.css). The canvas beneath is an opaque night
            navy; nothing paints over the links now. */}
        <div className="dark relative">
          {/* the conversation begins here, in the night */}
          <div className="relative mx-auto w-full max-w-3xl px-4 pb-28 text-center sm:px-6">
            <Reveal preset="lucent">
              <h2 className="text-h1 text-foreground">{closing("title")}</h2>
            </Reveal>
            <Reveal delay={0.15}>
              <div className="mt-9 flex justify-center">
                <Button variant="luminous" size="xl" asChild>
                  <Link href="/demo">{closingCta("cta")}</Link>
                </Button>
              </div>
            </Reveal>
          </div>

          <div className="relative mx-auto w-full max-w-6xl px-4 pb-5 sm:px-6">
            <StaggerGroup className="grid gap-10 sm:grid-cols-3">
              {columns.map((column) => (
                <StaggerItem key={column.heading}>
                  <nav aria-label={column.heading}>
                    <h2 className="text-eyebrow text-foreground/80">{column.heading}</h2>
                    <ul className="mt-4 space-y-2.5 text-sm">
                      {column.links.map((link) => (
                        <li key={link.href}>
                          <Link href={link.href} className={footerLinkClass}>
                            {link.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </StaggerItem>
              ))}
            </StaggerGroup>

            <div className="border-border/60 text-foreground/70 mt-12 flex flex-col gap-2 border-t pt-6 text-xs sm:flex-row sm:items-center sm:justify-between">
              {/* the identity, then ONE contact line carrying both channels
                  — the same sentence the contact page shows, so a reader who
                  meets it in both places meets the same words. It replaced
                  an address and a bare number listed as two more dot
                  separated items, which read as a list of two ways to say
                  the same thing. dir="ltr" stays on the email so an address
                  is never reordered inside rtl prose. */}
              <p>
                {legalName} · {t("crLine", { number: company.crNumber })} ·{" "}
                {direct.rich("prompt", {
                  email: company.email,
                  mail: (chunks) => (
                    <a
                      href={`mailto:${company.email}`}
                      dir="ltr"
                      className={footerMetaLinkClass}
                    >
                      {chunks}
                    </a>
                  ),
                  wa: (chunks) => (
                    <a
                      href={WHATSAPP_HREF}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={footerMetaLinkClass}
                    >
                      {chunks}
                    </a>
                  ),
                })}
              </p>
              <FooterRights />
            </div>
          </div>
        </div>
      </div>
    </footer>
  )
}
