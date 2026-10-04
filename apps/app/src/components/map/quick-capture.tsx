"use client"

import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import {
  ArrowLeftRightIcon,
  BriefcaseIcon,
  Building2Icon,
  BuildingIcon,
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  HashIcon,
  HouseIcon,
  KeyRoundIcon,
  LocateFixedIcon,
  MapPinIcon,
  MoveIcon,
  PlusIcon,
  StoreIcon,
  TagIcon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { POOR_ACCURACY_M, QUICK_KINDS, type BuildingKind, type MapContact, type Offers } from "@/lib/map/types"
import { cn } from "@/lib/utils"

import { ContactsSection } from "./contacts-section"
import { groupPhone, Keypad } from "./keypad"
import { toast } from "./map-toast"
import { MapSheet } from "./map-sheet"
import { newId } from "./outbox"
import { preparePhoto } from "./photo"
import type { GpsFix } from "./use-gps"

/** A photo taken before the pin is saved: queued with it on save. */
export type QuickPhoto = { id: string; blob: Blob; url: string }

export type QuickDraft = {
  target: "building" | "office"
  fix: GpsFix | null
  /** the founder set the place on the map by hand: no GPS accuracy applies */
  placed?: boolean
  kind?: BuildingKind
  offers?: Offers
  businessType?: "rental" | "sales" | "both" | "unknown"
  /** the number being typed on the keypad */
  phone?: string
  /** numbers already entered (0070: a building may carry several) */
  phones?: string[]
  /** the people behind it — owner, office, caretaker — as many as there are */
  contacts?: MapContact[]
  photos?: QuickPhoto[]
}

type Step = "locate" | "kind" | "offers" | "finish"

type Place = { lat: number; lng: number }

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

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="pb-1 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase">{children}</h3>
}

/**
 * QUICK CAPTURE (founder brief §3): four taps and no keyboard. Where am I →
 * what is it → what does it offer → save. The last step can also take, when
 * there is a moment for it: the place again (a fresh fix, or set by hand on
 * the map — the car is rarely parked on the building), every number on the
 * sign, every person behind it, and photos. On save the form resets for the
 * next building, and the sheet stays open — a street is several buildings
 * long. Mounted only while open, so closing it is a reset too.
 */
export function QuickCapture({
  onClose,
  gpsFix,
  gpsError,
  fixNow,
  onPlace,
  onSave,
}: {
  onClose: () => void
  gpsFix: GpsFix | null
  gpsError: string | null
  fixNow: () => Promise<GpsFix | null>
  /** hand the map over to set the place under a crosshair; `done` hears where (or null, cancelled) */
  onPlace: (at: Place | null, done: (place: Place | null) => void) => void
  onSave: (draft: QuickDraft) => Promise<void>
}) {
  const t = useTranslations("admin.map")
  const locale = useLocale()
  const [step, setStep] = useState<Step>("locate")
  const [draft, setDraft] = useState<QuickDraft>({ target: "building", fix: null })
  const [numberOpen, setNumberOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [saving, setSaving] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)

  // the photos' previews hold the phone's memory: let them go when the sheet does
  const previews = useRef(new Set<string>())
  useEffect(() => {
    const live = previews.current
    return () => {
      live.forEach((url) => URL.revokeObjectURL(url))
      live.clear()
    }
  }, [])
  const letGo = (url: string) => {
    URL.revokeObjectURL(url)
    previews.current.delete(url)
  }

  const reset = () => {
    ;(draft.photos ?? []).forEach((p) => letGo(p.url))
    setStep("locate")
    setDraft({ target: "building", fix: null })
    setNumberOpen(false)
  }

  const locate = async () => {
    setLocating(true)
    const fix = await fixNow()
    setLocating(false)
    setDraft((d) => ({ ...d, fix, placed: false }))
    setStep("kind")
  }

  const locateAgain = async () => {
    setLocating(true)
    const fix = await fixNow()
    setLocating(false)
    if (fix) setDraft((d) => ({ ...d, fix, placed: false }))
    else toast(t("gps.none"))
  }

  const placeOnMap = () => {
    setPlacing(true)
    const from = draft.fix ?? gpsFix
    onPlace(from ? { lat: from.lat, lng: from.lng } : null, (place) => {
      setPlacing(false)
      if (!place) return
      setDraft((d) => ({
        ...d,
        placed: true,
        fix: { lat: place.lat, lng: place.lng, accuracy: null, heading: null, speed: null, at: Date.now() },
      }))
    })
  }

  const addPhoto = async (file: File) => {
    try {
      const { blob } = await preparePhoto(file)
      const photo: QuickPhoto = { id: newId(), blob, url: URL.createObjectURL(blob) }
      previews.current.add(photo.url)
      setDraft((d) => ({ ...d, photos: [...(d.photos ?? []), photo] }))
    } catch {
      toast.error(t("photo.failed"))
    }
  }

  const removePhoto = (photo: QuickPhoto) => {
    letGo(photo.url)
    setDraft((d) => ({ ...d, photos: (d.photos ?? []).filter((p) => p.id !== photo.id) }))
  }

  const save = async () => {
    setSaving(true)
    try {
      await onSave(draft)
      // the photos now live in the outbox, which keeps its own copies
      reset()
    } finally {
      setSaving(false)
    }
  }

  const back = () => setStep(step === "finish" ? "offers" : step === "offers" ? "kind" : "locate")
  const BackIcon = locale === "ar" ? ChevronRightIcon : ChevronLeftIcon
  const accuracy = draft.fix?.accuracy ?? (draft.placed ? null : (gpsFix?.accuracy ?? null))
  const stepIndex = ["locate", "kind", "offers", "finish"].indexOf(step)
  const typing = numberOpen && (draft.phone ?? "").length > 0 && (draft.phone ?? "").length < 8

  // the map is in the founder's hands under the crosshair: the sheet steps
  // aside, keeping everything entered so far
  if (placing) return null

  return (
    <MapSheet
      open
      onClose={onClose}
      tall={step === "finish"}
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
      footer={
        step === "finish" ? (
          <Button type="button" size="lg" className="h-16 w-full text-lg" onClick={save} loading={saving} disabled={typing}>
            {t("quick.save")}
          </Button>
        ) : undefined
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
        <div className="flex flex-col gap-5 pt-1">
          <p className="text-sm text-muted-foreground">
            {[
              draft.target === "office" ? t("quick.office") : draft.kind ? t(`kind.${draft.kind}`) : null,
              draft.target === "office"
                ? draft.businessType && t(`business.${draft.businessType}`)
                : draft.offers && t(`offers.${draft.offers}`),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          {/* where it goes: the fix from the start, a fresh one, or set by hand */}
          <section className="flex flex-col gap-2.5 rounded-2xl border border-border p-3">
            <p className="flex items-center gap-2 text-sm">
              <MapPinIcon className="size-4 shrink-0 text-brand-ink" aria-hidden />
              {draft.placed
                ? t("quick.placedByHand")
                : accuracy === null
                  ? t("gps.none")
                  : accuracy > POOR_ACCURACY_M
                    ? t("gps.weak", { m: accuracy })
                    : t("gps.accuracy", { m: accuracy })}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={locateAgain} loading={locating}>
                <LocateFixedIcon aria-hidden />
                {t("quick.locateAgain")}
              </Button>
              <Button type="button" variant="secondary" onClick={placeOnMap}>
                <MoveIcon aria-hidden />
                {t("quick.placeOnMap")}
              </Button>
            </div>
          </section>

          {/* the numbers on the sign: as many as it carries */}
          <section className="flex flex-col gap-2.5">
            <SectionTitle>{t("quick.numbersTitle")}</SectionTitle>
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
              <Button type="button" variant="secondary" size="lg" className="h-14 w-full text-base" onClick={() => setNumberOpen(true)}>
                <HashIcon className="size-5" aria-hidden />
                {(draft.phones ?? []).length > 0 ? t("quick.anotherNumber") : t("quick.hasNumber")}
              </Button>
            )}
          </section>

          {/* the people behind it: owner, office, caretaker — as many as there are */}
          <ContactsSection
            contacts={draft.contacts ?? []}
            onSave={(contact) =>
              setDraft((d) => {
                const list = d.contacts ?? []
                return {
                  ...d,
                  contacts: list.some((c) => c.id === contact.id) ? list.map((c) => (c.id === contact.id ? contact : c)) : [...list, contact],
                }
              })
            }
            onDelete={(id) => setDraft((d) => ({ ...d, contacts: (d.contacts ?? []).filter((c) => c.id !== id) }))}
          />

          {/* photos of the place, sent with it */}
          <section className="flex flex-col gap-2.5">
            <SectionTitle>{t("quick.photosTitle")}</SectionTitle>
            {(draft.photos ?? []).length > 0 && (
              <ul className="grid grid-cols-3 gap-2">
                {(draft.photos ?? []).map((photo) => (
                  <li key={photo.id} className="relative aspect-square overflow-hidden rounded-xl bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element -- the phone's own copy, before it is sent */}
                    <img src={photo.url} alt="" className="size-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePhoto(photo)}
                      className="absolute end-1 top-1 inline-flex size-8 items-center justify-center rounded-full bg-card/90 text-foreground shadow"
                      aria-label={t("quick.removePhoto")}
                    >
                      <XIcon className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ""
                if (file) void addPhoto(file)
              }}
            />
            <Button type="button" variant="secondary" className="self-start" onClick={() => photoInput.current?.click()}>
              <CameraIcon aria-hidden />
              {t("photo.take")}
            </Button>
          </section>
        </div>
      )}
    </MapSheet>
  )
}
