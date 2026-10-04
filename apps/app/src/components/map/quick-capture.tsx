"use client"

import { useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import {
  ArrowLeftRightIcon,
  BriefcaseIcon,
  Building2Icon,
  BuildingIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  HashIcon,
  HouseIcon,
  KeyRoundIcon,
  LocateFixedIcon,
  PlusIcon,
  StoreIcon,
  TagIcon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { POOR_ACCURACY_M, QUICK_KINDS, type BuildingKind, type Offers } from "@/lib/map/types"
import { cn } from "@/lib/utils"

import { groupPhone, Keypad } from "./keypad"
import { MapSheet } from "./map-sheet"
import type { GpsFix } from "./use-gps"

export type QuickDraft = {
  target: "building" | "office"
  fix: GpsFix | null
  kind?: BuildingKind
  offers?: Offers
  businessType?: "rental" | "sales" | "both" | "unknown"
  /** the number being typed on the keypad */
  phone?: string
  /** numbers already entered (0070: a building may carry several) */
  phones?: string[]
}

type Step = "locate" | "kind" | "offers" | "finish"

const KIND_ICONS: Record<(typeof QUICK_KINDS)[number], typeof Building2Icon> = {
  residential: Building2Icon,
  commercial: StoreIcon,
  mixed: BuildingIcon,
  villa_compound: HouseIcon,
}

const OFFER_ICONS: Record<Offers, typeof Building2Icon> = {
  rent: KeyRoundIcon,
  sale: TagIcon,
  both: ArrowLeftRightIcon,
  unknown: CircleHelpIcon,
}

const BUSINESS: { value: NonNullable<QuickDraft["businessType"]>; offer: Offers }[] = [
  { value: "rental", offer: "rent" },
  { value: "sales", offer: "sale" },
  { value: "both", offer: "both" },
  { value: "unknown", offer: "unknown" },
]

function Tile({ icon: Icon, label, onClick, wide = false }: { icon: typeof Building2Icon; label: string; onClick: () => void; wide?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-3 py-4 text-base font-medium text-foreground shadow-sm active:scale-[0.98] active:bg-muted",
        wide && "col-span-2 min-h-16 flex-row"
      )}
    >
      <Icon className="size-7 text-brand-ink" aria-hidden />
      <span>{label}</span>
    </button>
  )
}

/**
 * QUICK CAPTURE (founder brief §3): four taps and no keyboard. Where am I →
 * what is it → what does it offer → save. A number on the sign is typed on
 * the big keypad; nothing else is asked. On save the form resets for the next
 * building, and the sheet stays open — a street is several buildings long.
 * Mounted only while open, so closing it is a reset too.
 */
export function QuickCapture({
  onClose,
  gpsFix,
  gpsError,
  fixNow,
  onSave,
}: {
  onClose: () => void
  gpsFix: GpsFix | null
  gpsError: string | null
  fixNow: () => Promise<GpsFix | null>
  onSave: (draft: QuickDraft) => Promise<void>
}) {
  const t = useTranslations("admin.map")
  const locale = useLocale()
  const [step, setStep] = useState<Step>("locate")
  const [draft, setDraft] = useState<QuickDraft>({ target: "building", fix: null })
  const [numberOpen, setNumberOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [saving, setSaving] = useState(false)

  const reset = () => {
    setStep("locate")
    setDraft({ target: "building", fix: null })
    setNumberOpen(false)
  }

  const locate = async () => {
    setLocating(true)
    const fix = await fixNow()
    setLocating(false)
    setDraft((d) => ({ ...d, fix }))
    setStep("kind")
  }

  const save = async () => {
    setSaving(true)
    try {
      await onSave(draft)
      reset()
    } finally {
      setSaving(false)
    }
  }

  const back = () => setStep(step === "finish" ? "offers" : step === "offers" ? "kind" : "locate")
  const BackIcon = locale === "ar" ? ChevronRightIcon : ChevronLeftIcon
  const accuracy = draft.fix?.accuracy ?? gpsFix?.accuracy ?? null
  const stepIndex = ["locate", "kind", "offers", "finish"].indexOf(step)

  return (
    <MapSheet
      open
      onClose={onClose}
      title={
        <span className="flex items-center gap-3">
          {step !== "locate" && (
            <button
              type="button"
              onClick={back}
              className="-ms-2 inline-flex size-10 items-center justify-center rounded-full hover:bg-muted"
              aria-label={t("quick.back")}
            >
              <BackIcon className="size-5" aria-hidden />
            </button>
          )}
          {t(`quick.steps.${step}`)}
          <span className="flex gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cn("size-1.5 rounded-full", i <= stepIndex ? "bg-brand-ink" : "bg-border")} />
            ))}
          </span>
        </span>
      }
    >
      {step === "locate" && (
        <div className="flex flex-col gap-3 pt-1">
          <Button type="button" size="lg" className="h-20 w-full text-lg" onClick={locate} loading={locating}>
            <LocateFixedIcon className="size-6" aria-hidden />
            {t("quick.locate")}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {gpsError === "denied"
              ? t("gps.denied")
              : accuracy === null
                ? t("gps.waiting")
                : accuracy > POOR_ACCURACY_M
                  ? t("gps.weak", { m: accuracy })
                  : t("gps.accuracy", { m: accuracy })}
          </p>
        </div>
      )}

      {step === "kind" && (
        <div className="grid grid-cols-2 gap-3 pt-1">
          {QUICK_KINDS.map((kind) => (
            <Tile
              key={kind}
              icon={KIND_ICONS[kind]}
              label={t(`kind.${kind}`)}
              onClick={() => {
                setDraft((d) => ({ ...d, target: "building", kind }))
                setStep("offers")
              }}
            />
          ))}
          <Tile
            wide
            icon={BriefcaseIcon}
            label={t("quick.office")}
            onClick={() => {
              setDraft((d) => ({ ...d, target: "office", kind: undefined }))
              setStep("offers")
            }}
          />
        </div>
      )}

      {step === "offers" && (
        <div className="grid grid-cols-2 gap-3 pt-1">
          {draft.target === "office"
            ? BUSINESS.map((b) => (
                <Tile
                  key={b.value}
                  icon={OFFER_ICONS[b.offer]}
                  label={t(`business.${b.value}`)}
                  onClick={() => {
                    setDraft((d) => ({ ...d, businessType: b.value }))
                    setStep("finish")
                  }}
                />
              ))
            : (["rent", "sale", "both", "unknown"] as const).map((o) => (
                <Tile
                  key={o}
                  icon={OFFER_ICONS[o]}
                  label={t(`offers.${o}`)}
                  onClick={() => {
                    setDraft((d) => ({ ...d, offers: o }))
                    setStep("finish")
                  }}
                />
              ))}
        </div>
      )}

      {step === "finish" && (
        <div className="flex flex-col gap-4 pt-1">
          <p className="text-sm text-muted-foreground">
            {[
              draft.target === "office" ? t("quick.office") : draft.kind ? t(`kind.${draft.kind}`) : null,
              draft.target === "office"
                ? draft.businessType && t(`business.${draft.businessType}`)
                : draft.offers && t(`offers.${draft.offers}`),
              accuracy !== null ? t("gps.accuracy", { m: accuracy }) : t("gps.none"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {(draft.phones ?? []).length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={t("quick.numbersAdded")}>
              {(draft.phones ?? []).map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, phones: (d.phones ?? []).filter((x) => x !== p) }))}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-muted px-3 text-[15px] tabular-nums"
                    aria-label={t("quick.removeNumber", { n: groupPhone(p) })}
                  >
                    <span dir="ltr">{groupPhone(p)}</span>
                    <XIcon className="size-4 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {numberOpen ? (
            <>
              <Keypad value={draft.phone ?? ""} onChange={(phone) => setDraft((d) => ({ ...d, phone }))} />
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={(draft.phone ?? "").length < 8}
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    phones: [...(d.phones ?? []).filter((x) => x !== d.phone), d.phone ?? ""],
                    phone: "",
                  }))
                }
              >
                <PlusIcon className="size-4" aria-hidden />
                {t("quick.anotherNumber")}
              </Button>
            </>
          ) : (
            <Button type="button" variant="secondary" size="lg" className="h-16 w-full text-lg" onClick={() => setNumberOpen(true)}>
              <HashIcon className="size-5" aria-hidden />
              {t("quick.hasNumber")}
            </Button>
          )}
          <Button
            type="button"
            size="lg"
            className="h-16 w-full text-lg"
            onClick={save}
            loading={saving}
            disabled={numberOpen && (draft.phone ?? "").length > 0 && (draft.phone ?? "").length < 8}
          >
            {t("quick.save")}
          </Button>
        </div>
      )}
    </MapSheet>
  )
}
