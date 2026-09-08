import {
  Building2,
  CalendarClock,
  Check,
  CreditCard,
  DoorOpen,
  FileText,
  ScrollText,
  UserRound,
  Users,
} from "lucide-react"
import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { StaggerGroup, StaggerItem } from "@/components/motion/stagger-group"
import { BrandVignetteStudio } from "@/components/sections/property/brand-vignette"
import { Section } from "@/components/shared/section"

/**
 * The platform page's depth: five capabilities, each with ITS OWN picture.
 *
 * The first cut ran all five through one alternating copy-and-checklist
 * template, which the founder read — fairly — as five of the same section.
 * Each capability now draws the thing it claims, as a small DOM vignette in
 * the site's own tokens: the chain of records, a row of cheques on their
 * dates, a lease with its clock, the two portals, and a workspace putting on
 * a client's colours. No screenshots here — these are diagrams, and a diagram
 * that pretends to be the product would break the never-mislabel rule.
 *
 * The rhythm varies on purpose: side-by-side, then a full-width band, then
 * side-by-side reversed, then a pair of cards, then a centred finale.
 */

/* ── shared bits ─────────────────────────────────────────────────────────── */

const eyebrowRule = (
  <hr className="rule-shimmer mt-3 w-12" aria-hidden="true" />
)

function Points({ items }: { items: string[] }) {
  return (
    <ul className="mt-7 grid gap-2.5 sm:grid-cols-2">
      {items.map((point) => (
        <li key={point} className="text-muted-foreground flex items-start gap-2.5 text-sm">
          <span
            className="bg-ice-veil text-ice mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md"
            aria-hidden="true"
          >
            <Check className="size-3" />
          </span>
          <span className="leading-snug">{point}</span>
        </li>
      ))}
    </ul>
  )
}

/* ── the vignettes ───────────────────────────────────────────────────────── */

/** 1 · management — the chain: building → unit → tenant, one unbroken file. */
export function ChainVignette({ t }: { t: Awaited<ReturnType<typeof getTranslations>> }) {
  const links = [
    { icon: Building2, label: t("vignettes.chain.building") },
    { icon: DoorOpen, label: t("vignettes.chain.unit") },
    { icon: UserRound, label: t("vignettes.chain.tenant") },
  ]
  return (
    <div aria-hidden="true" className="flex flex-col items-stretch gap-3">
      {links.map(({ icon: Icon, label }, index) => (
        <div key={label} className="flex flex-col items-center">
          {index > 0 ? (
            <span className="bg-ice-line h-5 w-0.5 rounded-full" />
          ) : null}
          <div className="glass flex w-full items-center gap-3.5 rounded-2xl px-5 py-4">
            <span className="bg-ice-veil text-ice flex size-10 shrink-0 items-center justify-center rounded-xl">
              <Icon className="size-5" />
            </span>
            <span className="font-heading text-base font-medium">{label}</span>
            <span className="text-muted-foreground ms-auto text-xs">
              {t("vignettes.chain.linked")}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

/** 2 · cheques — a row of cheques standing on their due dates. */
export function ChequeVignette({ t }: { t: Awaited<ReturnType<typeof getTranslations>> }) {
  const months = ["m1", "m2", "m3", "m4", "m5", "m6"] as const
  /* one of each state, so the ribbon reads as a system: quiet cleared marks,
     one due-soon carrying the reminder, one bounced carrying its flag */
  const state = ["cleared", "cleared", "due", "cleared", "bounced", "ahead"] as const
  return (
    <div aria-hidden="true" className="glass rounded-2xl p-6">
      {/* three columns on a phone — six abreast at 340px was the cramp the
          founder named */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {months.map((month, index) => (
          <div key={month} className="flex flex-col items-center gap-2.5">
            <span
              className={
                state[index] === "due"
                  ? "bg-lumen text-[var(--lumen-contrast)] flex h-12 w-full flex-col items-center justify-center rounded-lg text-[0.6rem] font-semibold"
                  : state[index] === "bounced"
                    ? "bg-destructive/12 text-destructive ring-destructive/30 flex h-12 w-full flex-col items-center justify-center rounded-lg text-[0.6rem] font-semibold ring-1"
                    : state[index] === "ahead"
                      ? "border-ice-line text-muted-foreground flex h-12 w-full flex-col items-center justify-center rounded-lg border border-dashed text-[0.6rem]"
                      : "bg-ice-veil text-muted-foreground flex h-12 w-full flex-col items-center justify-center rounded-lg text-[0.6rem] font-medium"
              }
            >
              <CreditCard className="size-3.5" />
              <span className="mt-1">{t(`vignettes.cheques.${state[index]}`)}</span>
            </span>
            <span className="text-muted-foreground text-[0.65rem]">{t(`vignettes.cheques.${month}`)}</span>
          </div>
        ))}
      </div>
      <p className="text-muted-foreground mt-5 flex items-center justify-center gap-2 text-xs">
        <CalendarClock className="text-ice size-3.5" aria-hidden="true" />
        {t("vignettes.cheques.caption")}
      </p>
    </div>
  )
}

/** 3 · contracts — one lease and its clock, the notice landing before the end. */
export function LeaseVignette({ t }: { t: Awaited<ReturnType<typeof getTranslations>> }) {
  return (
    <div aria-hidden="true" className="glass rounded-2xl p-6">
      <div className="flex items-center gap-3">
        <span className="bg-ice-veil text-ice flex size-10 items-center justify-center rounded-xl">
          <ScrollText className="size-5" />
        </span>
        <div>
          <p className="font-heading text-base font-medium">{t("vignettes.lease.name")}</p>
          <p className="text-muted-foreground text-xs">{t("vignettes.lease.term")}</p>
        </div>
        <span className="bg-rime text-rime-foreground ms-auto rounded-full px-3 py-1 text-xs font-medium">
          {t("vignettes.lease.active")}
        </span>
      </div>
      {/* the term, four-fifths spent — the whole claim of the section in one
          bar. The thumb and the fill read the SAME fraction (4/5) in the same
          coordinate system: the bar has no padding, the marker's inline-start
          lands on the fill's edge, and the half-width translate centres the
          ball exactly on it (mirrored under rtl). */}
      <div className="relative mt-6">
        <div className="bg-ice-veil h-2 w-full rounded-full">
          <div className="bg-lumen h-2 w-4/5 rounded-full" />
        </div>
        <div className="absolute -top-1.5 start-4/5 flex flex-col items-center ltr:-translate-x-1/2 rtl:translate-x-1/2">
          <span className="bg-background border-lumen size-5 rounded-full border-2" />
        </div>
      </div>
      <div className="text-muted-foreground mt-3 flex justify-between text-[0.65rem]">
        <span>{t("vignettes.lease.start")}</span>
        <span className="text-lumen font-medium">{t("vignettes.lease.notice")}</span>
        <span>{t("vignettes.lease.end")}</span>
      </div>
    </div>
  )
}

/** 4 · owners — the two portals, each with the one thing its person wants. */
export function PortalsVignette({ t }: { t: Awaited<ReturnType<typeof getTranslations>> }) {
  return (
    <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
      <div className="glass rounded-2xl p-5">
        <div className="flex items-center gap-2.5">
          <span className="bg-ice-veil text-ice flex size-8 items-center justify-center rounded-lg">
            <Users className="size-4" />
          </span>
          <span className="font-heading text-sm font-medium">{t("vignettes.portals.owner")}</span>
        </div>
        <p className="text-muted-foreground mt-4 text-xs">{t("vignettes.portals.ownerLine")}</p>
        <p className="font-heading mt-1 text-xl">{t("vignettes.portals.ownerFigure")}</p>
        <span className="text-lumen mt-3 inline-flex items-center gap-1.5 text-xs font-medium">
          <FileText className="size-3.5" />
          {t("vignettes.portals.statement")}
        </span>
      </div>
      <div className="glass rounded-2xl p-5">
        <div className="flex items-center gap-2.5">
          <span className="bg-ice-veil text-ice flex size-8 items-center justify-center rounded-lg">
            <UserRound className="size-4" />
          </span>
          <span className="font-heading text-sm font-medium">{t("vignettes.portals.tenant")}</span>
        </div>
        <p className="text-muted-foreground mt-4 text-xs">{t("vignettes.portals.tenantLine")}</p>
        <p className="font-heading mt-1 text-xl">{t("vignettes.portals.tenantFigure")}</p>
        <span className="bg-lumen text-[var(--lumen-contrast)] mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium">
          {t("vignettes.portals.pay")}
        </span>
      </div>
    </div>
  )
}

/**
 * 5 · white label — the same workspace putting on a client's colours, now at
 * the visitor's hand: the founder asked for the home studio's interaction
 * here, so this stays a thin server shell that resolves the copy — palette
 * names come from the home studio's own keys, because both stages offer the
 * same six palettes — and hands it to the client island.
 */
export async function BrandVignette({ t }: { t: Awaited<ReturnType<typeof getTranslations>> }) {
  const studio = await getTranslations("home.whiteLabel.studio")
  return (
    <BrandVignetteStudio
      labels={{
        initial: t("vignettes.brand.initial"),
        office: t("vignettes.brand.office"),
        action: t("vignettes.brand.action"),
        caption: t("vignettes.brand.caption"),
        hint: t("vignettes.brand.hint"),
        paletteLabel: studio("palette"),
        paletteNames: {
          sapphire: studio("palettes.sapphire"),
          violet: studio("palettes.violet"),
          emerald: studio("palettes.emerald"),
          amber: studio("palettes.amber"),
          rose: studio("palettes.rose"),
          graphite: studio("palettes.graphite"),
        },
      }}
    />
  )
}

/* ── the section ─────────────────────────────────────────────────────────── */

const POINTS = ["p1", "p2", "p3", "p4"] as const

export async function PropertyDeepFeatures() {
  const t = await getTranslations("property.deep")

  const copy = (key: string) => (
    <Reveal>
      <p className="text-eyebrow text-lumen">{t(`${key}.eyebrow`)}</p>
      {eyebrowRule}
      <h2 className="text-h2 mt-6">{t(`${key}.title`)}</h2>
      <p className="text-muted-foreground mt-5 leading-relaxed text-pretty">{t(`${key}.body`)}</p>
      <Points items={POINTS.map((point) => t(`${key}.points.${point}`))} />
    </Reveal>
  )

  return (
    <>
      {/* 1 — side by side, the chain on the end side */}
      <Section innerClassName="pt-6 sm:pt-10">
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          {copy("management")}
          <StaggerGroup stagger={0.1}>
            <StaggerItem preset="lucent">
              <ChainVignette t={t} />
            </StaggerItem>
          </StaggerGroup>
        </div>
      </Section>

      {/* 2 — a full-width band: the copy opens it, the ribbon runs under it */}
      <Section>
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <p className="text-eyebrow text-lumen">{t("cheques.eyebrow")}</p>
            <hr className="rule-shimmer mx-auto mt-3 w-12" aria-hidden="true" />
            <h2 className="text-h2 mt-6">{t("cheques.title")}</h2>
            <p className="text-muted-foreground mt-5 leading-relaxed text-pretty">
              {t("cheques.body")}
            </p>
          </Reveal>
        </div>
        <Reveal delay={0.12} className="mx-auto mt-12 max-w-3xl">
          <ChequeVignette t={t} />
        </Reveal>
      </Section>

      {/* 3 — side by side, mirrored: the lease card leads */}
      <Section>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          <Reveal className="lg:order-2">
            <p className="text-eyebrow text-lumen">{t("contracts.eyebrow")}</p>
            {eyebrowRule}
            <h2 className="text-h2 mt-6">{t("contracts.title")}</h2>
            <p className="text-muted-foreground mt-5 leading-relaxed text-pretty">
              {t("contracts.body")}
            </p>
            <Points items={POINTS.map((point) => t(`contracts.points.${point}`))} />
          </Reveal>
          <Reveal delay={0.1} className="lg:order-1">
            <LeaseVignette t={t} />
          </Reveal>
        </div>
      </Section>

      {/* 4 — the two portals side by side under their copy */}
      <Section>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          {copy("owners")}
          <Reveal delay={0.1}>
            <PortalsVignette t={t} />
          </Reveal>
        </div>
      </Section>

      {/* 5 — the finale, centred: the workspace changing into a client's coat */}
      <Section>
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <p className="text-eyebrow text-lumen">{t("whiteLabel.eyebrow")}</p>
            <hr className="rule-shimmer mx-auto mt-3 w-12" aria-hidden="true" />
            <h2 className="text-h2 mt-6">{t("whiteLabel.title")}</h2>
            <p className="text-muted-foreground mt-5 leading-relaxed text-pretty">
              {t("whiteLabel.body")}
            </p>
          </Reveal>
        </div>
        <Reveal delay={0.12} className="mt-12">
          <BrandVignette t={t} />
        </Reveal>
      </Section>
    </>
  )
}
