import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { ProblemChat } from "@/components/sections/home/problem-chat"
import { Section } from "@/components/shared/section"

/**
 * The problem, said once and shown once. The founder walked this section back
 * from four bulleted observations to the smallest thing that can carry it: a
 * title, one short line, and the office group chat reenacting the whole
 * story beside them. Fast readers get the claim in a glance; the chat
 * rewards the ones who linger.
 */
export async function HomeProblem() {
  const t = await getTranslations("home.problem")

  return (
    <Section>
      <div className="grid items-center gap-12 lg:grid-cols-[1fr_1fr] lg:gap-20">
        <Reveal>
          <p className="text-eyebrow text-lumen">{t("eyebrow")}</p>
          <h2 className="text-h2 mt-4">{t("title")}</h2>
          <p className="text-lede text-muted-foreground mt-6 max-w-md leading-relaxed text-pretty">
            {t("lede")}
          </p>
        </Reveal>

        {/* max-w-xl below lg: in the stacked layout (phones AND tablets) the
            chat card otherwise stretched across the whole measure — a 900px
            messenger reads as a banner, not a phone conversation */}
        <Reveal delay={0.12} className="mx-auto w-full max-w-xl lg:mx-0 lg:max-w-none">
          <ProblemChat
            title={t("chat.title")}
            messages={[
              { text: t("chat.m1") },
              { text: t("chat.m2"), out: true },
              { text: t("chat.m3") },
              { text: t("chat.m4"), urgent: true },
            ]}
          />
        </Reveal>
      </div>
    </Section>
  )
}
