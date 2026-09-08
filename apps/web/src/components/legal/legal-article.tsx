import { getTranslations } from "next-intl/server"

import type { LegalDoc } from "@/content/legal/types"

const URL_PATTERN = /(https?:\/\/[^\s)]+)/g

/** Renders plain legal text, turning bare URLs into working links. */
function LegalText({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN)

  return (
    <>
      {parts.map((part, index) =>
        part.startsWith("http://") || part.startsWith("https://") ? (
          <a
            key={index}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="text-lumen underline underline-offset-4"
          >
            {part}
          </a>
        ) : (
          part
        )
      )}
    </>
  )
}

/**
 * The quiet renderer for typed legal documents. No animation of any kind —
 * legal pages stay fast, trustworthy, and print-friendly.
 */
export async function LegalArticle({ doc }: { doc: LegalDoc }) {
  const t = await getTranslations("legal")

  return (
    <article>
      <h1 className="text-h1">{doc.title}</h1>
      <hr className="rule-shimmer rule-shimmer-animate mt-5 w-16" aria-hidden="true" />
      <p className="text-muted-foreground mt-5 text-sm">
        {t("lastUpdated", { date: doc.updated })}
      </p>
      <p className="text-lede text-muted-foreground mt-8">{doc.intro}</p>

      <div className="mt-14 space-y-12">
        {doc.sections.map((section, index) => (
          <section key={section.id} id={section.id}>
            <p className="text-eyebrow text-lumen">
              {String(index + 1).padStart(2, "0")}
            </p>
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
    </article>
  )
}
