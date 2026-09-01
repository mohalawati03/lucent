"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { LucentSignature } from "@/components/auth/lucent-signature"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { Locale } from "@/i18n/config"
import { LUCENT_ACCENT, LUCENT_PRIMARY } from "@/lib/brand"
import { DEFAULT_CENTER, GOVERNORATES } from "@/lib/onboarding/governorates"
import {
  stepSequence,
  type BuildingCount,
  type OnboardingState,
  type Ownership,
  type StepKey,
} from "@/lib/onboarding/state"
import { generateUnits, summariseUnitNumbers, type NumberingStyle } from "@/lib/onboarding/units"
import { formatOmaniPhone } from "@/lib/phone"
import { cn } from "@/lib/utils"

import {
  applyThemeVars,
  morphTheme,
  snapshotThemeVars,
  themeVarsFor,
} from "./theme-morph"
import { ColourPicker, type ColourPair } from "./colour-picker"
import { LogoDrop } from "./logo-drop"
import { MapPin } from "./map-pin"
import { useReducedMotion } from "./use-reduced-motion"
import {
  completeOnboarding,
  createFirstBuilding,
  generateBuildingUnits,
  inviteTeam,
  resetOnboardingForDev,
  saveBranding,
  saveOffice,
  saveOnboardingLanguage,
  saveProgress,
  uploadLogo,
} from "@/app/(onboarding)/actions"

export type WizardInitial = {
  state: OnboardingState
  office: { name_en: string; name_ar: string; phone: string; cr_number: string }
  logoUrl: string | null
  branding: ColourPair | null
  isDev: boolean
}

type Props = {
  locale: Locale
  initial: WizardInitial
  /** Where the suite is sold, resolved on the server (publicEnv throws in a
   *  browser bundle), so the one Lucent signature can be a real link. */
  suiteUrl: string
}

/** The Lucent starting theme, computed the same way the server does. */
const LUCENT_VARS = () => themeVarsFor(LUCENT_PRIMARY, LUCENT_ACCENT)

export const Wizard = ({ locale, initial, suiteUrl }: Props) => {
  const t = useTranslations("property.onboarding")
  const tChrome = useTranslations("chrome")
  const router = useRouter()
  const dir = locale === "ar" ? "rtl" : "ltr"
  const reduced = useReducedMotion()
  const [pending, startTransition] = useTransition()

  // ── collected answers ──────────────────────────────────────────────────────
  const [answers, setAnswers] = useState<OnboardingState>(initial.state)
  const [office, setOffice] = useState(initial.office)
  const [branding, setBranding] = useState<ColourPair | null>(initial.branding)
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(initial.logoUrl)
  const [extracted, setExtracted] = useState<ColourPair[]>([])
  const [gov, setGov] = useState(DEFAULT_CENTER.key)
  const [center, setCenter] = useState({ lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng })
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [building, setBuilding] = useState({ name_en: initial.state.buildingName ?? "", name_ar: "" })
  const [units, setUnits] = useState<{ floors: number; perFloor: number; style: NumberingStyle }>({
    floors: 3,
    perFloor: 4,
    style: "floor",
  })
  const [emails, setEmails] = useState<string[]>([""])

  // ── step pointer + slide direction ─────────────────────────────────────────
  const sequence = stepSequence(answers)
  const startKey = (initial.state.step as StepKey) ?? "language"
  const [stepKey, setStepKey] = useState<StepKey>(
    sequence.includes(startKey) ? startKey : "language"
  )
  const index = Math.max(0, sequence.indexOf(stepKey))
  const [slideDir, setSlideDir] = useState<1 | -1>(1)

  // ── the theme: Lucent until he chooses, then his, morphing across the seam ──
  const keepTheme = useRef(false)
  useEffect(() => {
    const keys = Object.keys(LUCENT_VARS())
    const original = snapshotThemeVars(keys)
    // A fresh run starts on the Lucent theme so the morph is a real crossing; a
    // resume after the colours step keeps the theme he already chose.
    if (initial.branding) {
      applyThemeVars(themeVarsFor(initial.branding.primary, initial.branding.accent))
    } else {
      applyThemeVars(LUCENT_VARS())
    }
    return () => {
      // Leaving mid-wizard restores the org's real theme; finishing keeps his.
      if (!keepTheme.current) applyThemeVars(original)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* The object URL behind the branded column's logo plate. Revoked when it is
     replaced and when the wizard unmounts, so a person who tries four logos
     does not leave four blobs behind. `initial.logoUrl` is a real URL and is
     never revoked, which is why only blob: URLs are tracked here. */
  const blobUrl = useRef<string | null>(null)
  useEffect(
    () => () => {
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current)
    },
    []
  )

  const persist = (progress: Partial<OnboardingState>) => {
    setAnswers((prev) => ({ ...prev, ...progress, skipped: { ...(prev.skipped ?? {}), ...(progress.skipped ?? {}) } }))
    startTransition(async () => {
      await saveProgress(progress)
    })
  }

  const goto = (target: StepKey, direction: 1 | -1) => {
    setSlideDir(direction)
    setStepKey(target)
  }

  const nextKeyFrom = (from: StepKey, seq: StepKey[]): StepKey => {
    const i = seq.indexOf(from)
    return seq[Math.min(seq.length - 1, i + 1)]
  }

  const advance = (progress: Partial<OnboardingState> = {}) => {
    const seq = stepSequence({ ...answers, ...progress })
    const target = nextKeyFrom(stepKey, seq)
    setAnswers((prev) => ({ ...prev, ...progress, step: target, skipped: { ...(prev.skipped ?? {}), ...(progress.skipped ?? {}) } }))
    goto(target, 1)
  }

  const back = () => {
    if (index === 0) return
    const target = sequence[index - 1]
    goto(target, -1)
    startTransition(async () => {
      await saveProgress({ step: target })
    })
  }

  const skip = () => {
    startTransition(async () => {
      await saveProgress({ step: nextKeyFrom(stepKey, sequence), skipped: { [stepKey]: true } })
    })
    advance({ skipped: { [stepKey]: true } })
  }

  // ── the signature morph ─────────────────────────────────────────────────────
  const pickColour = (pair: ColourPair) => {
    setBranding(pair)
    const from = snapshotThemeVars(Object.keys(LUCENT_VARS()))
    const to = themeVarsFor(pair.primary, pair.accent)
    morphTheme(from, to, { reduced })
  }

  // ── per-step commit ─────────────────────────────────────────────────────────
  const commitLanguage = (language: Locale) => {
    const target = nextKeyFrom("language", sequence)
    startTransition(async () => {
      await saveOnboardingLanguage(language, { step: target })
      router.refresh()
    })
    goto(target, 1)
  }

  const commitOffice = () => {
    const target = nextKeyFrom("office", stepSequence(answers))
    startTransition(async () => {
      await saveOffice(office, { step: target })
    })
    setAnswers((prev) => ({ ...prev, step: target }))
    goto(target, 1)
  }

  const commitLogo = () => {
    if (!logoFile) {
      advance()
      return
    }
    const form = new FormData()
    form.append("logo", logoFile)
    const target = nextKeyFrom("logo", stepSequence(answers))
    startTransition(async () => {
      await uploadLogo(form)
      await saveProgress({ step: target })
    })
    setAnswers((prev) => ({ ...prev, step: target }))
    goto(target, 1)
  }

  const commitColours = () => {
    const target = nextKeyFrom("colours", stepSequence(answers))
    if (branding) {
      const pair = branding
      startTransition(async () => {
        await saveBranding(
          { primary_color: pair.primary, accent_color: pair.accent },
          { step: target }
        )
      })
    } else {
      persist({ step: target })
    }
    setAnswers((prev) => ({ ...prev, step: target }))
    goto(target, 1)
  }

  const commitBuilding = () => {
    const target = nextKeyFrom("building", stepSequence(answers))
    startTransition(async () => {
      const res = await createFirstBuilding(
        {
          name_en: building.name_en,
          name_ar: building.name_ar,
          latitude: pin?.lat ?? center.lat,
          longitude: pin?.lng ?? center.lng,
          governorate: gov,
        },
        { step: target }
      )
      if (res.ok && res.buildingId) {
        setAnswers((prev) => ({ ...prev, buildingId: res.buildingId, buildingName: building.name_en, step: target }))
      }
    })
    setAnswers((prev) => ({ ...prev, buildingName: building.name_en, step: target }))
    goto(target, 1)
  }

  const commitUnits = () => {
    const target = nextKeyFrom("units", stepSequence(answers))
    const buildingId = answers.buildingId
    startTransition(async () => {
      // Only count what was actually written. With the building step skipped
      // there is no buildingId, generateBuildingUnits early-returns, and nothing
      // is created, so the Done screen must not claim a fabricated total.
      const created = buildingId
        ? await generateBuildingUnits(
            { buildingId, floors: units.floors, unitsPerFloor: units.perFloor, style: units.style },
            { step: target }
          ).then((res) => res?.created ?? 0)
        : 0
      setAnswers((prev) => ({ ...prev, unitsCreated: created, unitStyle: units.style, step: target }))
    })
    goto(target, 1)
  }

  const commitTeam = () => {
    const target = nextKeyFrom("team", stepSequence(answers))
    const clean = emails.map((e) => e.trim()).filter(Boolean)
    startTransition(async () => {
      if (clean.length > 0) await inviteTeam(clean, { step: target })
      else await saveProgress({ step: target })
    })
    setAnswers((prev) => ({ ...prev, invitesSent: clean.length, step: target }))
    goto(target, 1)
  }

  const finish = () => {
    keepTheme.current = true
    startTransition(async () => {
      await completeOnboarding({ step: "done" })
      router.push("/tenants/new")
    })
  }

  const goDashboard = () => {
    keepTheme.current = true
    startTransition(async () => {
      await completeOnboarding({ step: "done" })
      router.push("/")
    })
  }

  // ── render ──────────────────────────────────────────────────────────────────
  const total = sequence.length
  const stepNumber = index + 1
  /* The office names itself in step 3, so the branded column's heading becomes
     the office's own name the moment it is typed. Before that it says what is
     happening. Same rule as everywhere else in the product: the name follows
     the READER's language, not the organisation's default. */
  const officeName = (locale === "ar" ? office.name_ar : office.name_en).trim()
  const panelHeading = officeName || t("panelTitle")

  return (
    <div className="flex min-w-0 flex-1">
      {/* ── THE BRANDED COLUMN ────────────────────────────────────────────────
          The same field the sign-in screen has, and the same field the rail
          will be tomorrow — which is the point: it starts on the LUCENT theme
          and MORPHS to the office's own colours the instant they are chosen in
          step 5, because `--org-rail` is one of the sixteen properties
          theme-morph walks. The one deliberately noticeable animation in the
          product (§8.14) is now the whole room changing, not a chip. */}
      <aside className="relative hidden shrink-0 flex-col justify-between overflow-hidden bg-rail p-10 text-rail-foreground lg:flex lg:w-[36%] xl:w-[32%] xl:p-12">
        <svg
          aria-hidden
          viewBox="0 0 200 200"
          preserveAspectRatio="xMidYMax slice"
          className="pointer-events-none absolute inset-0 size-full text-rail-border opacity-60"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.4"
        >
          {[34, 58, 82, 106, 130, 154, 178].map((r) => (
            <circle key={r} cx="100" cy="200" r={r} />
          ))}
        </svg>

        <div className="relative flex min-h-0 flex-col gap-7">
          {logoPreview ? (
            /* Uploaded three steps ago and already in place: the office watches
               its own mark arrive in the product rather than being told it
               will. A porcelain plate under it, because an office logo is
               almost always dark ink drawn for white paper. */
            <span className="flex max-w-40 items-center justify-center rounded-2xl bg-rail-active p-3.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoPreview}
                alt={t("logo.previewAlt")}
                className="h-10 w-auto object-contain"
              />
            </span>
          ) : null}

          <p className="heading text-2xl">{panelHeading}</p>

          {/* "Step N of M", never a vague bar (§8.14) — and at this width it can
              be the whole map rather than a count, so nobody has to wonder what
              is still coming. */}
          <ol className="flex min-w-0 flex-col">
            {sequence.map((key, i) => (
              <StepRow
                key={key}
                label={t(`step.${key}`)}
                position={i + 1}
                state={i < index ? "done" : i === index ? "current" : "todo"}
              />
            ))}
          </ol>
        </div>

        <LucentSignature
          href={suiteUrl}
          label={tChrome("poweredBy")}
          className="relative self-start text-rail-muted-foreground"
        />
      </aside>

      {/* ── THE STEP COLUMN ───────────────────────────────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col px-5 py-4 sm:px-8 sm:py-6">
        {initial.isDev && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-pending-surface px-3.5 py-2.5 text-2xs text-pending">
            <span>{t("dev.banner")}</span>
            <button
              type="button"
              className="underline underline-offset-4 pointer-coarse:min-h-11"
              onClick={() =>
                startTransition(async () => {
                  await resetOnboardingForDev()
                  router.refresh()
                })
              }
            >
              {t("dev.reset")}
            </button>
          </div>
        )}

        {/* Below lg the branded column is gone, so the count comes back — the
            same information, in the room that has space for it. */}
        {stepKey !== "welcome" && (
          <div className="mb-6 flex shrink-0 items-center gap-3 lg:hidden">
            <p className="numeric text-2xs font-medium text-muted-foreground">
              {t("progress", { current: stepNumber, total })}
            </p>
            <div className="flex flex-1 gap-1" aria-hidden>
              {sequence.map((key, i) => (
                <span
                  key={key}
                  className={cn(
                    "h-1 flex-1 rounded-full transition-colors motion-reduce:transition-none",
                    i <= index ? "bg-primary" : "bg-border"
                  )}
                />
              ))}
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col items-center justify-center py-2">
          <div className="flex w-full max-w-xl flex-col gap-5">
            <section className="flex min-h-72 flex-col rounded-card bg-card p-7 text-card-foreground max-sm:p-5">
              <StepPanel
                stepKey={stepKey}
                slideDir={dir === "rtl" ? ((slideDir * -1) as 1 | -1) : slideDir}
                reduced={reduced}
              >
                {stepKey === "language" && (
                  <StepLanguage locale={locale} t={t} onPick={commitLanguage} pending={pending} />
                )}
                {stepKey === "welcome" && <StepWelcome t={t} />}
                {stepKey === "office" && <StepOffice t={t} value={office} onChange={setOffice} />}
                {stepKey === "logo" && (
                  <StepLogo
                    t={t}
                    initialUrl={initial.logoUrl}
                    onSelect={(file, colours) => {
                      setLogoFile(file)
                      setExtracted(pairsFromColours(colours))
                      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current)
                      blobUrl.current = file ? URL.createObjectURL(file) : null
                      setLogoPreview(blobUrl.current ?? initial.logoUrl)
                    }}
                  />
                )}
                {stepKey === "colours" && (
                  <StepColours t={t} selected={branding} extracted={extracted} onPick={pickColour} />
                )}
                {stepKey === "buildings" && (
                  <StepBuildings
                    t={t}
                    value={answers.buildingCount}
                    onPick={(count) => {
                      setAnswers((prev) => ({ ...prev, buildingCount: count }))
                      persist({ buildingCount: count })
                      advance({ buildingCount: count })
                    }}
                  />
                )}
                {stepKey === "ownership" && (
                  <StepOwnership
                    t={t}
                    ownership={answers.ownership}
                    multiOwner={answers.multiOwner}
                    onOwnership={(o) => setAnswers((prev) => ({ ...prev, ownership: o }))}
                    onMultiOwner={(m) => setAnswers((prev) => ({ ...prev, multiOwner: m }))}
                  />
                )}
                {stepKey === "building" && (
                  <StepBuilding
                    t={t}
                    value={building}
                    onChange={setBuilding}
                    gov={gov}
                    onGov={(key) => {
                      setGov(key)
                      const g = GOVERNORATES.find((entry) => entry.key === key) ?? DEFAULT_CENTER
                      setCenter({ lat: g.lat, lng: g.lng })
                    }}
                    center={center}
                    zoom={GOVERNORATES.find((g) => g.key === gov)?.zoom ?? DEFAULT_CENTER.zoom}
                    onPin={setPin}
                  />
                )}
                {stepKey === "units" && (
                  <StepUnits t={t} locale={locale} value={units} onChange={setUnits} />
                )}
                {stepKey === "team" && <StepTeam t={t} emails={emails} onChange={setEmails} />}
                {stepKey === "done" && (
                  <StepDone
                    t={t}
                    locale={locale}
                    answers={answers}
                    manyBuildings={answers.buildingCount === "many"}
                    onPrimary={finish}
                    onDashboard={goDashboard}
                    pending={pending}
                  />
                )}
              </StepPanel>
            </section>

            {/* footer: back + skip + continue, on the canvas rather than on the
                card — the card is the question, these are what you do with it.
                Language and Done own their own actions. */}
            {stepKey !== "language" && stepKey !== "done" && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" size="xl" onClick={back} disabled={index === 0}>
                  <ArrowLeftIcon aria-hidden className={dir === "rtl" ? "rotate-180" : ""} />
                  {t("back")}
                </Button>
                <div className="flex items-center gap-2">
                  {isSkippable(stepKey) && (
                    <Button variant="ghost" size="xl" onClick={skip} disabled={pending}>
                      {t("later")}
                    </Button>
                  )}
                  <Button
                    size="xl"
                    onClick={continueFor(stepKey, {
                      commitOffice,
                      commitLogo,
                      commitColours,
                      commitBuilding,
                      commitUnits,
                      commitTeam,
                      advance,
                    })}
                    loading={pending}
                  >
                    {t("continue")}
                    <ArrowRightIcon aria-hidden className={dir === "rtl" ? "rotate-180" : ""} />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="flex shrink-0 justify-center pb-1 lg:hidden">
          <LucentSignature
            href={suiteUrl}
            label={tChrome("poweredBy")}
            className="text-muted-foreground"
          />
        </footer>
      </div>
    </div>
  )
}

// ── which steps carry an "I'll do this later" (§8.14: everything skippable, but
//    the ones with a real answer to defer) ──────────────────────────────────────
const SKIPPABLE: StepKey[] = ["office", "logo", "colours", "ownership", "building", "units", "team"]
const isSkippable = (key: StepKey) => SKIPPABLE.includes(key)

const continueFor = (
  key: StepKey,
  handlers: {
    commitOffice: () => void
    commitLogo: () => void
    commitColours: () => void
    commitBuilding: () => void
    commitUnits: () => void
    commitTeam: () => void
    advance: (p?: Partial<OnboardingState>) => void
  }
) => {
  switch (key) {
    case "office":
      return handlers.commitOffice
    case "logo":
      return handlers.commitLogo
    case "colours":
      return handlers.commitColours
    case "ownership":
      return () => handlers.advance()
    case "building":
      return handlers.commitBuilding
    case "units":
      return handlers.commitUnits
    case "team":
      return handlers.commitTeam
    default:
      return () => handlers.advance()
  }
}

const pairsFromColours = (colours: string[]): ColourPair[] => {
  if (colours.length === 0) return []
  return colours.map((primary, i) => ({
    primary,
    accent: colours[(i + 1) % colours.length] ?? primary,
  }))
}

/** One destination on the branded column's map. */
const StepRow = ({
  label,
  position,
  state,
}: {
  label: string
  position: number
  state: "done" | "current" | "todo"
}) => (
  <li
    aria-current={state === "current" ? "step" : undefined}
    className="flex items-center gap-3 py-1.5"
  >
    <span
      aria-hidden
      className={cn(
        "numeric flex size-7 shrink-0 items-center justify-center rounded-full text-2xs transition-colors motion-reduce:transition-none",
        state === "todo"
          ? "border border-rail-border text-rail-muted-foreground"
          : "bg-rail-active text-rail-active-foreground"
      )}
    >
      {state === "done" ? <CheckIcon className="size-3.5" /> : position}
    </span>
    <span
      className={cn(
        "min-w-0 truncate text-sm",
        state === "current" ? "font-medium text-rail-foreground" : "text-rail-muted-foreground"
      )}
    >
      {label}
    </span>
  </li>
)

// ── slide wrapper: 260ms ease-out, none under reduced motion (§8.14) ───────────
const StepPanel = ({
  stepKey,
  slideDir,
  reduced,
  children,
}: {
  stepKey: string
  slideDir: 1 | -1
  reduced: boolean
  children: React.ReactNode
}) => {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reduced || !ref.current) return
    const animation = ref.current.animate(
      [
        { transform: `translateX(${slideDir * 24}px)`, opacity: 0 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
    )
    return () => animation.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepKey])

  return (
    <div ref={ref} className="flex min-w-0 flex-1 flex-col">
      {children}
    </div>
  )
}

// ── steps ───────────────────────────────────────────────────────────────────

type T = ReturnType<typeof useTranslations>

const StepShell = ({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children?: React.ReactNode
}) => (
  <div className="flex min-w-0 flex-col gap-5">
    <div className="flex flex-col gap-1.5">
      <h1 className="heading text-2xl">{title}</h1>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
    {children}
  </div>
)

const StepLanguage = ({
  locale,
  t,
  onPick,
  pending,
}: {
  locale: Locale
  t: T
  onPick: (l: Locale) => void
  pending: boolean
}) => (
  <div className="flex flex-1 flex-col justify-center gap-6">
    {/* Both scripts, both directions, in one line: whoever opens this can read
        at least one half of it, which is the whole job of screen one. */}
    <h1 className="heading text-center text-2xl">{t("language.title")}</h1>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <button
        type="button"
        dir="rtl"
        lang="ar"
        disabled={pending}
        onClick={() => onPick("ar")}
        className={cn(
          "flex h-24 items-center justify-center rounded-xl border-2 text-xl font-semibold transition-colors motion-reduce:transition-none",
          locale === "ar"
            ? "border-primary bg-brand-wash text-brand-ink"
            : "border-border hover:border-muted-foreground"
        )}
      >
        العربية
      </button>
      <button
        type="button"
        dir="ltr"
        lang="en"
        disabled={pending}
        onClick={() => onPick("en")}
        className={cn(
          "flex h-24 items-center justify-center rounded-xl border-2 text-xl font-semibold transition-colors motion-reduce:transition-none",
          locale === "en"
            ? "border-primary bg-brand-wash text-brand-ink"
            : "border-border hover:border-muted-foreground"
        )}
      >
        English
      </button>
    </div>
  </div>
)

const StepWelcome = ({ t }: { t: T }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
    <span
      aria-hidden
      className="flex size-14 items-center justify-center rounded-2xl bg-brand-wash text-brand-ink"
    >
      <CheckIcon className="size-7" />
    </span>
    <h1 className="heading text-3xl">{t("welcome.title")}</h1>
    <p className="max-w-md text-base text-balance text-muted-foreground">{t("welcome.body")}</p>
  </div>
)

const StepOffice = ({
  t,
  value,
  onChange,
}: {
  t: T
  value: { name_en: string; name_ar: string; phone: string; cr_number: string }
  onChange: (v: { name_en: string; name_ar: string; phone: string; cr_number: string }) => void
}) => (
  <StepShell title={t("office.title")} hint={t("office.hint")}>
    <div className="flex flex-col gap-4">
      <Field label={t("office.nameEn")}>
        <Input inputSize="xl" dir="ltr" lang="en" value={value.name_en} onChange={(e) => onChange({ ...value, name_en: e.target.value })} />
      </Field>
      <Field label={t("office.nameAr")}>
        <Input inputSize="xl" dir="rtl" lang="ar" value={value.name_ar} onChange={(e) => onChange({ ...value, name_ar: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("office.phone")}>
          {/* Blur re-groups the number as +968 XXXX XXXX, the same quiet pass
              the settings form runs (org-profile-form, note 74b) — typing is
              never interrupted, and a non-Omani number passes through
              untouched. Routed through onChange because this input is
              controlled: writing to the DOM node would be overwritten by the
              next render. */}
          <Input
            inputSize="xl"
            inputMode="tel"
            dir="ltr"
            className="numeric"
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
            onBlur={(e) => onChange({ ...value, phone: formatOmaniPhone(e.target.value) })}
          />
        </Field>
        <Field label={t("office.cr")}>
          <Input inputSize="xl" dir="ltr" className="numeric" value={value.cr_number} onChange={(e) => onChange({ ...value, cr_number: e.target.value })} />
        </Field>
      </div>
    </div>
  </StepShell>
)

const StepLogo = ({
  t,
  initialUrl,
  onSelect,
}: {
  t: T
  initialUrl: string | null
  onSelect: (file: File | null, colours: string[]) => void
}) => (
  <StepShell title={t("logo.title")} hint={t("logo.hint")}>
    <LogoDrop
      initialUrl={initialUrl}
      onSelect={onSelect}
      browseLabel={t("logo.browse")}
      cameraLabel={t("logo.camera")}
      dropHint={t("logo.drop")}
      previewAlt={t("logo.previewAlt")}
    />
  </StepShell>
)

const StepColours = ({
  t,
  selected,
  extracted,
  onPick,
}: {
  t: T
  selected: ColourPair | null
  extracted: ColourPair[]
  onPick: (pair: ColourPair) => void
}) => (
  <StepShell title={t("colours.title")} hint={t("colours.hint")}>
    <WorkspacePreview buttonLabel={t("colours.previewButton")} />
    <ColourPicker
      selected={selected}
      onPick={onPick}
      extracted={extracted}
      presetLabel={t("colours.presets")}
      extractedLabel={t("colours.extracted")}
      customLabel={t("colours.custom")}
      primaryLabel={t("colours.primary")}
      accentLabel={t("colours.accent")}
    />
  </StepShell>
)

/**
 * The small workspace he is about to own, so he watches the software become
 * his rather than reading that it will.
 *
 * IT DRAWS THE SHIPPED RAIL. The previous version painted a WHITE sidebar with
 * a brand-wash strip in it — the chrome from before ruling 1, when the rail was
 * a white pill. The rail has been a DEEP FIELD IN THE OFFICE'S OWN COLOUR for a
 * while now, so this promised a workspace that no longer exists, and the one
 * screen whose entire job is "this is what you are choosing" was showing the
 * wrong thing. It is `--rail` here, with a porcelain active circle and quiet
 * `--rail-muted-foreground` marks beside it, which is exactly what the rail is
 * made of — every token below is one the real chrome reads.
 */
const PREVIEW_BARS = [0.5, 0.72, 0.4, 0.9, 0.62] as const

const WorkspacePreview = ({ buttonLabel }: { buttonLabel: string }) => (
  /* Two planes, not three: the warm canvas with the rail laid on it, and one
     porcelain card beside it. The page ground is left out on purpose — this
     already sits on porcelain, and page-on-porcelain is a 1.05:1 step nobody
     can see at a sixth of scale. */
  <div aria-hidden className="flex h-36 gap-2.5 rounded-2xl bg-canvas p-2.5">
    <div className="flex w-11 shrink-0 flex-col items-center gap-2 rounded-2xl bg-rail py-3">
      {/* the office's mark, then the destinations: the lit one a porcelain
          circle carrying a dark glyph, the resting ones hairline outlines */}
      <span className="size-5 shrink-0 rounded-md bg-rail-active" />
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-rail-active">
        <span className="size-2.5 rounded-xs bg-rail-active-foreground" />
      </span>
      <span className="size-6 shrink-0 rounded-full border border-rail-border" />
    </div>
    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
      {/* the accent is the chart series on every dashboard, so it is shown
          rather than described — both halves of the pair are on this screen */}
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 rounded-2xl bg-card p-3">
        <span className="block h-1.5 w-1/3 shrink-0 rounded-full bg-hairline" />
        <div className="flex h-10 shrink-0 items-end gap-1.5">
          {PREVIEW_BARS.map((height, i) => (
            <span
              key={i}
              className="flex-1 rounded-t-xs bg-brand-accent"
              style={{ height: `${Math.round(height * 100)}%` }}
            />
          ))}
        </div>
      </div>
      <span className="inline-flex shrink-0 items-center self-start rounded-md bg-primary px-2.5 py-1 text-2xs text-primary-foreground">
        {buttonLabel}
      </span>
    </div>
  </div>
)

const StepBuildings = ({
  t,
  value,
  onPick,
}: {
  t: T
  value: BuildingCount | undefined
  onPick: (count: BuildingCount) => void
}) => (
  <StepShell title={t("buildings.title")}>
    <div className="grid gap-3">
      {(["one", "few", "many"] as BuildingCount[]).map((count) => (
        <ChoiceCard key={count} active={value === count} title={t(`buildings.${count}`)} hint={count === "many" ? t("buildings.manyHint") : undefined} onClick={() => onPick(count)} />
      ))}
    </div>
  </StepShell>
)

const StepOwnership = ({
  t,
  ownership,
  multiOwner,
  onOwnership,
  onMultiOwner,
}: {
  t: T
  ownership: Ownership | undefined
  multiOwner: "yes" | "no" | undefined
  onOwnership: (o: Ownership) => void
  onMultiOwner: (m: "yes" | "no") => void
}) => (
  <StepShell title={t("ownership.title")}>
    <div className="grid gap-3">
      {(["own", "manage", "both"] as Ownership[]).map((o) => (
        <ChoiceCard key={o} active={ownership === o} title={t(`ownership.${o}`)} onClick={() => onOwnership(o)} />
      ))}
    </div>
    {/* percentage shares are NEVER mentioned unless he manages for others AND a
        building has more than one owner (§8.14 step 6) */}
    {(ownership === "manage" || ownership === "both") && (
      <div className="mt-1 flex flex-col gap-3 rounded-xl bg-muted p-4">
        <p className="text-sm font-medium">{t("ownership.multiTitle")}</p>
        <div className="grid grid-cols-2 gap-3">
          {(["no", "yes"] as const).map((m) => (
            <ChoiceCard key={m} active={multiOwner === m} title={t(`ownership.multi.${m}`)} onClick={() => onMultiOwner(m)} />
          ))}
        </div>
        {multiOwner === "yes" && (
          <p className="text-2xs text-tertiary-foreground">{t("ownership.sharesNote")}</p>
        )}
      </div>
    )}
  </StepShell>
)

const StepBuilding = ({
  t,
  value,
  onChange,
  gov,
  onGov,
  center,
  zoom,
  onPin,
}: {
  t: T
  value: { name_en: string; name_ar: string }
  onChange: (v: { name_en: string; name_ar: string }) => void
  gov: string
  onGov: (key: string) => void
  center: { lat: number; lng: number }
  zoom: number
  onPin: (p: { lat: number; lng: number }) => void
}) => (
  <StepShell title={t("building.title")} hint={t("building.hint")}>
    <div className="flex flex-col gap-4">
      <Field label={t("building.name")}>
        <Input inputSize="xl" dir="ltr" lang="en" value={value.name_en} onChange={(e) => onChange({ ...value, name_en: e.target.value })} />
      </Field>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{t("building.location")}</p>
        <div className="flex flex-wrap gap-1.5">
          {GOVERNORATES.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => onGov(g.key)}
              aria-pressed={gov === g.key}
              className={cn(
                "rounded-full border px-3 py-1 text-2xs transition-colors motion-reduce:transition-none pointer-coarse:min-h-11",
                gov === g.key
                  ? "border-primary bg-brand-wash text-brand-ink"
                  : "border-border text-muted-foreground hover:border-muted-foreground"
              )}
            >
              {t(`governorate.${g.key}`)}
            </button>
          ))}
        </div>
        <MapPin
          key={gov}
          center={center}
          zoom={zoom}
          onChange={onPin}
          label={t("building.mapLabel")}
          zoomInLabel={t("building.zoomIn")}
          zoomOutLabel={t("building.zoomOut")}
        />
        <p className="text-2xs text-tertiary-foreground">{t("building.mapHint")}</p>
      </div>
    </div>
  </StepShell>
)

const StepUnits = ({
  t,
  locale,
  value,
  onChange,
}: {
  t: T
  locale: Locale
  value: { floors: number; perFloor: number; style: NumberingStyle }
  onChange: (v: { floors: number; perFloor: number; style: NumberingStyle }) => void
}) => {
  const preview = generateUnits({ floors: value.floors, unitsPerFloor: value.perFloor, style: value.style })
  const total = preview.length
  const summary = summariseUnitNumbers(preview.map((u) => u.unitNumber), locale)

  return (
    <StepShell title={t("units.title")} hint={t("units.hint")}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col divide-y divide-hairline">
          <Stepper label={t("units.floors")} value={value.floors} min={1} max={50} onChange={(floors) => onChange({ ...value, floors })} />
          <Stepper label={t("units.perFloor")} value={value.perFloor} min={1} max={40} onChange={(perFloor) => onChange({ ...value, perFloor })} />
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t("units.style")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["floor", "sequential"] as NumberingStyle[]).map((style) => (
              <ChoiceCard key={style} active={value.style === style} title={t(`units.styleName.${style}`)} hint={t(`units.styleExample.${style}`)} onClick={() => onChange({ ...value, style })} />
            ))}
          </div>
        </div>
        {/* the confirmation §8.14 asks for, live as he adjusts */}
        <div className="rounded-xl bg-brand-wash px-4 py-3.5">
          <p className="numeric text-base font-medium text-brand-ink">
            {t("units.confirm", { count: total })}
          </p>
          <p className="numeric mt-1 text-2xs text-brand-ink">
            {summary.text}
            {summary.hiddenRanges > 0 ? t("units.more", { count: summary.hiddenRanges }) : ""}
          </p>
        </div>
      </div>
    </StepShell>
  )
}

const StepTeam = ({
  t,
  emails,
  onChange,
}: {
  t: T
  emails: string[]
  onChange: (emails: string[]) => void
}) => (
  <StepShell title={t("team.title")} hint={t("team.hint")}>
    <div className="flex flex-col gap-3">
      {emails.map((email, i) => (
        <Input
          key={i}
          inputSize="xl"
          type="email"
          inputMode="email"
          dir="ltr"
          placeholder={t("team.placeholder")}
          value={email}
          onChange={(e) => {
            const next = [...emails]
            next[i] = e.target.value
            onChange(next)
          }}
        />
      ))}
      <Button variant="ghost" size="lg" className="self-start" onClick={() => onChange([...emails, ""])}>
        {t("team.add")}
      </Button>
    </div>
  </StepShell>
)

const StepDone = ({
  t,
  locale,
  answers,
  manyBuildings,
  onPrimary,
  onDashboard,
  pending,
}: {
  t: T
  locale: Locale
  answers: OnboardingState
  manyBuildings: boolean
  onPrimary: () => void
  onDashboard: () => void
  pending: boolean
}) => {
  const summary = manyBuildings
    ? t("done.summaryMany")
    : t("done.summary", {
        building: answers.buildingName ?? t("done.aBuilding"),
        units: new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM").format(answers.unitsCreated ?? 0),
      })

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
      <span
        aria-hidden
        className="flex size-14 items-center justify-center rounded-2xl bg-brand-wash text-brand-ink"
      >
        <CheckIcon className="size-7" />
      </span>
      <h1 className="heading text-3xl">{t("done.title")}</h1>
      <p className="numeric max-w-md text-base text-balance text-muted-foreground">{summary}</p>
      <div className="flex w-full max-w-xs flex-col gap-2">
        <Button size="xl" onClick={onPrimary} loading={pending}>
          {manyBuildings ? t("done.ctaImport") : t("done.cta")}
          <ArrowRightIcon aria-hidden />
        </Button>
        <Button variant="ghost" size="xl" onClick={onDashboard} disabled={pending}>
          {t("done.dashboard")}
        </Button>
      </div>
    </div>
  )
}

// ── small shared bits ─────────────────────────────────────────────────────────

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    <Label>{label}</Label>
    {children}
  </div>
)

const ChoiceCard = ({
  active,
  title,
  hint,
  onClick,
}: {
  active: boolean
  title: string
  hint?: string
  onClick: () => void
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={cn(
      "flex min-h-14 flex-col justify-center gap-0.5 rounded-xl border-2 px-4 py-3 text-start transition-colors motion-reduce:transition-none",
      active
        ? "border-primary bg-brand-wash text-brand-ink"
        : "border-border hover:border-muted-foreground"
    )}
  >
    <span className="text-base font-medium">{title}</span>
    {hint && (
      <span className={cn("text-2xs", active ? "text-brand-ink" : "text-tertiary-foreground")}>
        {hint}
      </span>
    )}
  </button>
)

const Stepper = ({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <span className="text-base font-medium">{label}</span>
    <div className="flex items-center gap-2">
      {/* Circular icon controls, the workspace's own shape for a small action. */}
      <Button
        variant="outline"
        size="icon"
        className="rounded-full"
        onClick={() => onChange(Math.max(min, value - 1))}
        aria-label={`${label} -`}
      >
        −
      </Button>
      <span className="numeric w-10 text-center text-lg font-semibold">{value}</span>
      <Button
        variant="outline"
        size="icon"
        className="rounded-full"
        onClick={() => onChange(Math.min(max, value + 1))}
        aria-label={`${label} +`}
      >
        +
      </Button>
    </div>
  </div>
)
