import { getLocale, getTranslations } from "next-intl/server"

import { company } from "@/content/company"
import type { LegalDoc } from "@/content/legal/types"
import { Link } from "@/i18n/navigation"

/* [words](/path) — a link to another page of the site — or a bare address */
const TOKEN = /(\[[^\]]+\]\(\/[^)\s]*\)|https?:\/\/[^\s)]+)/g
const INTERNAL = /^\[([^\]]+)\]\((\/[^)\s]*)\)$/

/** Renders plain legal text, turning site links and bare URLs into links. */
function LegalText({ text }: { text: string }) {
  const parts = text.split(TOKEN)

  return (
    <>
      {parts.map((part, index) => {
        const internal = part.match(INTERNAL)
        if (internal) {
          return (
            <Link key={index} href={internal[2]} className="text-lumen underline underline-offset-4">
              {internal[1]}
            </Link>
          )
        }
        if (part.startsWith("http://") || part.startsWith("https://")) {
          return (
            <a
              key={index}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
              className="text-lumen underline underline-offset-4"
            >
              {part}
            </a>
          )
        }
        return part
      })}
    </>
  )
}

/**
 * The quiet renderer for the policy pages. No animation of any kind — legal
 * pages stay fast, trustworthy, and print-friendly.
 *
 * Every page carries what the Oct 2026 spec asks of a policy: the date and
 * the version, the legal entity (name, commercial registration, country,
 * phone, email), and the line saying the Arabic text governs.
 */
export async function LegalArticle({ doc }: { doc: LegalDoc }) {
  const t = await getTranslations("legal")
  const locale = await getLocale()
  const date = new Intl.DateTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-GB", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(`${doc.updated}T00:00:00Z`))

  return (
    <article>
      <h1 className="text-h1">{doc.title}</h1>
      <hr className="rule-shimmer rule-shimmer-animate mt-5 w-16" aria-hidden="true" />
      <p className="text-muted-foreground mt-5 text-sm">
        {t("lastUpdated", { date })} · {t("version", { version: doc.version })}
      </p>
      <p className="text-muted-foreground mt-1 text-sm">
        {t("entity", { name: company.legalName, number: company.crNumber })} ·{" "}
        <span dir="ltr">9232 9300</span> ·{" "}
        <a href={`mailto:${company.email}`} dir="ltr" className="hover:text-foreground underline-offset-4 hover:underline">
          {company.email}
        </a>
      </p>
      <p className="text-lede text-muted-foreground mt-8">
        <LegalText text={doc.intro} />
      </p>

      <div className="mt-14 space-y-12">
        {doc.sections.map((section, index) => (
          <section key={section.id} id={section.id}>
            <p className="text-eyebrow text-lumen">{String(index + 1).padStart(2, "0")}</p>
            <h2 className="text-h3 mt-2">{section.heading}</h2>
            <div className="mt-4 space-y-4">
              {section.blocks.map((block, blockIndex) => {
                if (block.type === "p") {
                  return (
                    <p key={blockIndex} className="text-foreground/90 leading-relaxed">
                      <LegalText text={block.text} />
                    </p>
                  )
                }
                if (block.type === "list") {
                  return (
                    <ul key={blockIndex} className="list-disc space-y-2 ps-5">
                      {block.items.map((item, itemIndex) => (
                        <li key={itemIndex} className="text-foreground/90 leading-relaxed">
                          <LegalText text={item} />
                        </li>
                      ))}
                    </ul>
                  )
                }
                return (
                  <div
                    key={blockIndex}
                    className="border-ice-line bg-ice-veil/40 text-muted-foreground rounded-lg border p-4 text-sm leading-relaxed"
                  >
                    <LegalText text={block.text} />
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      <p className="border-border/70 text-muted-foreground mt-16 border-t pt-6 text-sm">{t("governs")}</p>
    </article>
  )
}
