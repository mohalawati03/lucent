import { getTranslations } from "next-intl/server"
import { BanknoteIcon, CalendarX2Icon, HousePlusIcon } from "lucide-react"

import { Reveal } from "@/components/motion/reveal"
import { ProblemChat } from "@/components/sections/home/problem-chat"
import { Section } from "@/components/shared/section"

const ITEMS = [
  { key: "p1", Icon: BanknoteIcon },
  { key: "p2", Icon: CalendarX2Icon },
  { key: "p3", Icon: HousePlusIcon },
] as const

/**
 * The problem (the Oct 2026 spec §3.2): the claim, the office group chat
 * reenacting it (the founder's own picture of "runs on memory"), and the
 * three moments every office here recognises — a cheque lost in a drawer, a
 * contract that expired unnoticed, a unit sold that nobody told the office
 * about.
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

        {/* max-w-xl below lg: in the stacked layout a full-measure chat card
            reads as a banner, not a phone conversation */}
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

      <Reveal delay={0.08}>
        <ul className="mt-14 grid gap-4 md:grid-cols-3 md:gap-5">
          {ITEMS.map(({ key, Icon }) => (
            <li key={key} className="glass flex h-full flex-col gap-3 rounded-2xl p-6">
              <span
                aria-hidden="true"
                className="bg-ice-veil text-foreground/90 flex size-10 items-center justify-center rounded-full"
              >
                <Icon className="size-5" />
              </span>
              <h3 className="text-base font-medium">{t(`items.${key}.title`)}</h3>
              <p className="text-muted-foreground text-sm leading-relaxed">{t(`items.${key}.body`)}</p>
            </li>
          ))}
        </ul>
      </Reveal>
    </Section>
  )
}
