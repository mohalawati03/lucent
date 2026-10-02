import { getTranslations, getLocale } from "next-intl/server"

import { WHATSAPP_HREF } from "@/components/chat/whatsapp"
import { LeadForm } from "@/components/sections/contact/lead-form"
import { Toaster } from "@/components/ui/sonner"
import { company } from "@/content/company"

/* the header nav's hover underline, spoken here (round 6 — the two
   destinations in the contact line are the one place the founder wants it,
   real destinations, not the gallery's photographs): the line grows from
   the logical start of the reading direction (origin-left, mirrored under
   rtl even though the address itself sits ltr), wears after:bg-current so
   it takes whatever colour the text is showing (ice at rest, foreground
   under the pointer), and stands still under reduced motion. inline-block
   gives the after: line a solid box to span. */
const directLinkClass =
  "text-lumen hover:text-foreground focus-visible:text-foreground relative inline-block transition-colors after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 after:bg-current after:transition-transform after:duration-300 after:ease-out motion-reduce:after:transition-none hover:after:scale-x-100 focus-visible:after:scale-x-100"

export async function ContactSection() {
  const t = await getTranslations("contact")
  const locale = await getLocale()
  const address = locale === "ar" ? company.addressAr : company.address

  return (
    <div className="grid items-start gap-16 lg:grid-cols-2 lg:gap-20">
      <div>
        <h1
          className="text-h1 animate-hero-enter"
          style={{ "--hero-delay": "0.1s" } as React.CSSProperties}
        >
          {t("heroSection.title")}
        </h1>
        <p
          className="text-lede text-muted-foreground animate-hero-enter mt-6 max-w-xl text-balance"
          style={{ "--hero-delay": "0.25s" } as React.CSSProperties}
        >
          {t("heroSection.lede")}
        </p>
        <div
          className="animate-hero-enter mt-12"
          style={{ "--hero-delay": "0.4s" } as React.CSSProperties}
        >
          <hr className="rule-shimmer rule-shimmer-animate w-16" aria-hidden="true" />
          {/* ONE contact line, both channels inside it. It used to be two
              sentences ("Prefer email?" / "Prefer WhatsApp?") that said the
              same thing twice; the founder read them as redundant. Only the
              two destinations are links — the words around them stay plain
              text, and the whole sentence stays a single translatable unit
              so Arabic keeps its own word order and its own connective. The
              email keeps dir="ltr" because an address must not have its
              parts reordered inside rtl prose; the WhatsApp chunk is a word
              in each language, so it needs no direction of its own. */}
          <p className="text-muted-foreground mt-6">
            {t.rich("direct.prompt", {
              email: company.email,
              mail: (chunks) => (
                <a
                  href={`mailto:${company.email}`}
                  dir="ltr"
                  className={directLinkClass}
                >
                  {chunks}
                </a>
              ),
              wa: (chunks) => (
                <a
                  href={WHATSAPP_HREF}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={directLinkClass}
                >
                  {chunks}
                </a>
              ),
            })}
          </p>
          <p className="text-muted-foreground mt-4 text-sm">{address}</p>
        </div>
      </div>

      <div
        className="glass animate-hero-enter rounded-2xl p-6 sm:p-10"
        style={{ "--hero-delay": "0.3s" } as React.CSSProperties}
      >
        <LeadForm />
        {/* the toasts the form raises; mounted here, the one page that uses
            them, rather than shipping the toast library on every page */}
        <Toaster />
      </div>
    </div>
  )
}
