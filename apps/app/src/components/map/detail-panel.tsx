"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import {
  BriefcaseIcon,
  CheckIcon,
  CloudUploadIcon,
  ImagePlusIcon,
  MessageCircleIcon,
  MoveIcon,
  NavigationIcon,
  PhoneIcon,
  RefreshCwIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UserPlusIcon,
} from "lucide-react"
import { toast } from "./map-toast"

import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatDate, formatNumber } from "@/lib/format"
import { directionsUrl, telUrl, whatsappUrl } from "@/lib/map/geo"
import {
  BUILDING_KINDS,
  BUSINESS_TYPES,
  CALL_OUTCOMES,
  CONTACT_ROLES,
  MAP_QUALITIES,
  MAP_STATUSES,
  OFFERS,
  POOR_ACCURACY_M,
  type BuildingRow,
  type MapContact,
  type MapDetail,
  type MapStatus,
  type OfficeRow,
} from "@/lib/map/types"
import { cn } from "@/lib/utils"

import { MapSheet } from "./map-sheet"
import { ContactsSection } from "./contacts-section"
import { localDetail, queuedCapture, withQueued } from "./local-pins"
import type { OutboxEntry } from "./outbox"
import { ChoiceChip, StatusDot, StatusLabel } from "./status-ui"

export type Selection = { kind: "building" | "office"; id: string; pending?: boolean }

type Row = BuildingRow | OfficeRow
type Patch = Record<string, unknown>

const isBuilding = (d: MapDetail | null): d is Extract<MapDetail, { kind: "building" }> => d?.kind === "building"

// ── one editable line ──────────────────────────────────────────────────────

type Editor =
  | { type: "text"; max?: number }
  | { type: "textarea"; max?: number }
  | { type: "number"; min?: number; max?: number }
  | { type: "tel" }
  | { type: "date" }
  | { type: "select"; options: readonly string[]; label: (v: string) => string; allowEmpty?: boolean }

function Field({
  label,
  value,
  editor,
  onSave,
  display,
}: {
  label: string
  value: string | number | null | undefined
  editor: Editor
  onSave: (value: string | number | null) => void
  display?: string
}) {
  const t = useTranslations("admin.map.detail")
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")

  const begin = () => {
    setDraft(value === null || value === undefined ? "" : String(value))
    setEditing(true)
  }

  const commit = () => {
    setEditing(false)
    const trimmed = draft.trim()
    const before = value === null || value === undefined ? "" : String(value)
    if (trimmed === before) return
    if (editor.type === "number") {
      if (trimmed === "") return onSave(null)
      const n = Number(trimmed.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)))
      if (!Number.isFinite(n)) return
      return onSave(Math.round(n))
    }
    onSave(trimmed === "" ? null : trimmed)
  }

  const shown =
    display ??
    (value === null || value === undefined || value === ""
      ? null
      : editor.type === "select"
        ? editor.label(String(value))
        : String(value))

  const inputClass =
    "w-full rounded-xl border border-input bg-card px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <div className="flex flex-col gap-1 border-b border-border/70 py-2.5 last:border-b-0">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      {editing ? (
        editor.type === "select" ? (
          <select
            autoFocus
            className={inputClass}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
          >
            {editor.allowEmpty !== false && <option value="">—</option>}
            {editor.options.map((o) => (
              <option key={o} value={o}>
                {editor.label(o)}
              </option>
            ))}
          </select>
        ) : editor.type === "textarea" ? (
          <textarea
            autoFocus
            className={cn(inputClass, "min-h-24")}
            value={draft}
            maxLength={editor.max ?? 4000}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false)
            }}
          />
        ) : (
          <input
            autoFocus
            className={inputClass}
            value={draft}
            type={editor.type === "date" ? "date" : "text"}
            inputMode={editor.type === "number" || editor.type === "tel" ? "numeric" : undefined}
            dir={editor.type === "tel" || editor.type === "number" ? "ltr" : undefined}
            maxLength={editor.type === "text" ? (editor.max ?? 200) : 40}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit()
              if (e.key === "Escape") setEditing(false)
            }}
          />
        )
      ) : (
        <button
          type="button"
          onClick={begin}
          className={cn(
            "min-h-9 rounded-lg text-start text-[15px] hover:bg-muted/60",
            shown === null && "text-muted-foreground"
          )}
        >
          {shown ?? t("empty")}
        </button>
      )}
    </div>
  )
}

/** Yes / no / not known, for the questions a glance from the car may not settle. */
function TriState({ label, value, onSave }: { label: string; value: boolean | null; onSave: (v: boolean | null) => void }) {
  const t = useTranslations("admin.map.detail")
  return (
    <div className="flex flex-col gap-1.5 border-b border-border/70 py-2.5">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-2">
        {([true, false, null] as const).map((v) => (
          <ChoiceChip key={String(v)} selected={value === v} onClick={() => onSave(v)} className="min-h-9 px-3 text-sm">
            {v === true ? t("yes") : v === false ? t("no") : t("unknown")}
          </ChoiceChip>
        ))}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col pt-4">
      <h3 className="pb-1 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

// ── the panel ──────────────────────────────────────────────────────────────

export function DetailPanel({
  selection,
  entries,
  refreshKey,
  online,
  onClose,
  onEdit,
  onVisit,
  onDelete,
  onMove,
  onAddPhoto,
  onSelect,
  onDiscardPending,
  onContactSave,
  onContactDelete,
}: {
  selection: Selection
  /** the outbox: a pin still on the phone is read from it, and every pin shows what is still queued for it */
  entries: OutboxEntry[]
  refreshKey: number
  online: boolean
  onClose: () => void
  onEdit: (sel: Selection, patch: Patch) => void
  onVisit: (sel: Selection, visit: { kind: string; outcome?: string | null; note?: string | null }) => void
  onDelete: (sel: Selection) => void
  onMove: (sel: Selection, at: { lat: number; lng: number }) => void
  onAddPhoto: (sel: Selection, file: File) => void
  onSelect: (sel: Selection, at: { lat: number; lng: number }) => void
  onDiscardPending: (sel: Selection) => void
  onContactSave: (sel: Selection, contact: MapContact) => void
  onContactDelete: (sel: Selection, id: string) => void
}) {
  const t = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const [detail, setDetail] = useState<MapDetail | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "offline" | "missing">("loading")
  const [patch, setPatch] = useState<Patch>({})
  const [afterCall, setAfterCall] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [converting, setConverting] = useState(false)
  const [note, setNote] = useState("")
  // contacts added, edited or removed here, shown before the server answers
  const [contactEdits, setContactEdits] = useState<{ saved: Record<string, MapContact>; deleted: string[] }>({
    saved: {},
    deleted: [],
  })
  const photoInput = useRef<HTMLInputElement>(null)

  const [reloads, setReloads] = useState(0)

  // the pin, read fresh whenever something for it has just been sent
  useEffect(() => {
    if (selection.pending) return
    const ctrl = new AbortController()
    fetch(`/admin/map/api/detail?kind=${selection.kind}&id=${selection.id}`, { cache: "no-store", signal: ctrl.signal })
      .then(async (res) => {
        if (res.status === 404) {
          setState("missing")
          return
        }
        if (!res.ok) throw new Error(String(res.status))
        setDetail((await res.json()) as MapDetail)
        setState("ready")
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setState((s) => (s === "ready" ? s : "offline"))
      })
    return () => ctrl.abort()
  }, [selection.id, selection.kind, selection.pending, refreshKey, reloads])

  // A pin still on the phone is read from its queued capture — and that copy
  // is kept once the capture has gone, until the server's own copy is read,
  // so the sheet never empties under a field being edited. Whatever is still
  // queued for the pin (edits, people, notes, photos) is laid over either.
  const capture = selection.pending ? queuedCapture(entries, selection.id) : null
  const [phoneCopy, setPhoneCopy] = useState<{ from: OutboxEntry; detail: MapDetail } | null>(null)
  if (capture && phoneCopy?.from !== capture) setPhoneCopy({ from: capture, detail: localDetail(capture) })
  const base = detail ?? phoneCopy?.detail ?? (capture ? localDetail(capture) : null)
  const view = base ? withQueued(base, entries) : null

  const row = view ? ({ ...view.row, ...patch } as Row) : null
  const building = isBuilding(view) ? ({ ...view.row, ...patch } as BuildingRow) : null
  const office = view?.kind === "office" ? ({ ...view.row, ...patch } as OfficeRow) : null

  const save = (p: Patch) => {
    setPatch((prev) => {
      const next = { ...prev, ...p }
      // the database moves a pin with a number to the call list; mirror it
      const phone = "sign_phone" in p ? p.sign_phone : "phone" in p ? p.phone : undefined
      if (phone && row?.status === "no_contact_info" && !("status" in p)) next.status = "not_contacted"
      return next
    })
    onEdit(selection, p)
  }

  const contacts: MapContact[] = (() => {
    const known = (view?.contacts ?? []).map((c) => contactEdits.saved[c.id] ?? c)
    const added = Object.values(contactEdits.saved).filter((c) => !known.some((b) => b.id === c.id))
    return [...known, ...added].filter((c) => !contactEdits.deleted.includes(c.id))
  })()
  const contactPhone = contacts.map((c) => c.phone ?? c.phone_2).find((p): p is string => Boolean(p)) ?? null
  const contactEmail = contacts.map((c) => c.email).find((e): e is string => Boolean(e)) ?? null

  // the sign's number first; a contact's when the sign has none
  const phone = building?.sign_phone ?? office?.phone ?? contactPhone
  const phone2 = building?.sign_phone_2 ?? office?.phone_2 ?? null
  const reachable = Boolean(phone || contactEmail)

  const saveContact = (contact: MapContact) => {
    setContactEdits((e) => ({ ...e, saved: { ...e.saved, [contact.id]: contact } }))
    // the database moves a pin with a contact to the call list; mirror it
    if (row?.status === "no_contact_info") setPatch((p) => ({ ...p, status: "not_contacted" }))
    onContactSave(selection, contact)
  }
  const deleteContact = (id: string) => {
    setContactEdits((e) => ({ ...e, deleted: [...e.deleted, id] }))
    onContactDelete(selection, id)
  }

  const callTo = (number: string) => {
    onVisit(selection, { kind: "call" })
    setAfterCall(true)
    window.location.assign(telUrl(number))
  }
  const whatsappTo = (number: string) => {
    const url = whatsappUrl(number)
    if (!url) return
    onVisit(selection, { kind: "whatsapp" })
    setAfterCall(true)
    window.open(url, "_blank", "noopener")
  }

  const convert = async () => {
    setConverting(true)
    try {
      const res = await fetch("/admin/map/api/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: selection.kind, id: selection.id }),
      })
      const json = (await res.json().catch(() => ({}))) as { id?: string; linked?: boolean; error?: string }
      if (!res.ok || !json.id) {
        toast.error(json.error === "no_phone" ? t("detail.convertNeedsPhone") : t("detail.convertFailed"))
        return
      }
      setPatch((p) => ({ ...p, prospect_id: json.id }))
      toast.success(json.linked ? t("detail.convertLinked") : t("detail.converted"), {
        action: { label: t("detail.openProspect"), onClick: () => window.open(`/admin/prospects?open=${json.id}`, "_self") },
      })
    } finally {
      setConverting(false)
    }
  }

  const retryTranscript = async () => {
    const res = await fetch("/admin/map/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: selection.id }),
    })
    const json = (await res.json().catch(() => ({}))) as { status?: string }
    if (json.status === "done") {
      toast.success(t("detail.transcribed"))
      setReloads((n) => n + 1)
    } else toast.error(json.status === "unavailable" ? t("detail.transcriptUnavailable") : t("detail.transcriptFailed"))
  }

  const title = row
    ? row.name || (selection.kind === "office" ? t("detail.office") : t("detail.unnamed"))
    : selection.kind === "office"
      ? t("detail.office")
      : t("detail.unnamed")

  return (
    <MapSheet
      open
      tall
      onClose={onClose}
      title={<span className="flex min-w-0 items-center gap-2 truncate">{title}</span>}
    >
      {state === "loading" && !row && <p className="py-6 text-center text-sm text-muted-foreground">{t("detail.loading")}</p>}
      {state === "offline" && !row && <p className="py-6 text-center text-sm text-muted-foreground">{t("detail.offline")}</p>}
      {state === "missing" && !row && <p className="py-6 text-center text-sm text-muted-foreground">{t("detail.missing")}</p>}

      {row && (
        <div className="flex flex-col">
          {/* still on the phone: everything works, the changes queue behind it */}
          {selection.pending && (
            <div className="mb-3 flex items-start gap-2.5 rounded-2xl bg-muted/70 p-3 text-sm">
              <CloudUploadIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p>
                <span className="font-medium">{t("detail.pendingTitle")}</span>
                {" — "}
                <span className="text-muted-foreground">{t("detail.pendingEditable")}</span>
              </p>
            </div>
          )}
          {/* who and where, at a glance */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            <StatusLabel status={row.status} className="font-medium" />
            {row.quality && <span className="text-muted-foreground">{t(`quality.${row.quality}`)}</span>}
            {(row.wilayat || row.area) && (
              <bdi className="text-muted-foreground">{[row.area, row.wilayat].filter(Boolean).join(" · ")}</bdi>
            )}
          </div>
          {building && (building.units_estimate || building.floors || building.shops_estimate) ? (
            <p className="pt-1 text-sm text-muted-foreground">
              {[
                building.units_estimate ? t("detail.unitsShort", { n: building.units_estimate }) : null,
                building.shops_estimate ? t("detail.shopsShort", { n: building.shops_estimate }) : null,
                building.floors ? t("detail.floorsShort", { n: building.floors }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          {row.gps_accuracy_m !== null && row.gps_accuracy_m > POOR_ACCURACY_M && (
            <p className="flex items-center gap-1.5 pt-1.5 text-sm text-muted-foreground">
              <TriangleAlertIcon className="size-4" aria-hidden />
              {t("detail.roughLocation", { m: Math.round(row.gps_accuracy_m) })}
            </p>
          )}

          {/* the three things done from a car */}
          <div className="grid grid-cols-3 gap-2 pt-4">
            <Button type="button" size="lg" disabled={!phone} onClick={() => phone && callTo(phone)}>
              <PhoneIcon aria-hidden />
              {t("detail.call")}
            </Button>
            <Button type="button" size="lg" variant="secondary" disabled={!phone || !whatsappUrl(phone)} onClick={() => phone && whatsappTo(phone)}>
              <MessageCircleIcon aria-hidden />
              {t("detail.whatsapp")}
            </Button>
            <Button type="button" size="lg" variant="secondary" asChild>
              <a href={directionsUrl(row)} target="_blank" rel="noopener noreferrer">
                <NavigationIcon aria-hidden />
                {t("detail.directions")}
              </a>
            </Button>
          </div>
          {phone && (
            <p dir="ltr" className="pt-2 text-center text-sm tabular-nums text-muted-foreground">
              {[phone, phone2].filter(Boolean).join("  ·  ")}
            </p>
          )}

          {afterCall && (
            <div className="mt-3 rounded-2xl bg-muted/70 p-3">
              <p className="pb-2 text-sm font-medium">{t("detail.howDidItGo")}</p>
              <div className="flex flex-wrap gap-2">
                {CALL_OUTCOMES.map((s) => (
                  <ChoiceChip
                    key={s}
                    selected={row.status === s}
                    onClick={() => {
                      save({ status: s })
                      setAfterCall(false)
                    }}
                  >
                    <StatusDot status={s} />
                    {t(`status.${s}`)}
                  </ChoiceChip>
                ))}
              </div>
            </div>
          )}

          {building?.needs_review === true && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-border p-3">
              <span className="text-sm">{t("detail.needsReview")}</span>
              <Button type="button" size="sm" onClick={() => save({ reviewed: true, needs_review: false })}>
                <CheckIcon aria-hidden />
                {t("detail.confirm")}
              </Button>
            </div>
          )}

          <Section title={t("detail.statusTitle")}>
            <div className="flex flex-wrap gap-2 pt-1">
              {MAP_STATUSES.map((s) => (
                <ChoiceChip key={s} selected={row.status === s} onClick={() => save({ status: s })} className="min-h-10 px-3 text-sm">
                  <StatusDot status={s} />
                  {t(`status.${s}`)}
                </ChoiceChip>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-3">
              {MAP_QUALITIES.map((q) => (
                <ChoiceChip
                  key={q}
                  selected={row.quality === q}
                  onClick={() => save({ quality: row.quality === q ? null : q })}
                  className="min-h-10 px-3 text-sm"
                >
                  {t(`quality.${q}`)}
                </ChoiceChip>
              ))}
            </div>
          </Section>

          <Section title={t("detail.nextTitle")}>
            <Field label={t("fields.next_action")} value={row.next_action} editor={{ type: "text", max: 300 }} onSave={(v) => save({ next_action: v })} />
            <Field
              label={t("fields.next_action_date")}
              value={row.next_action_date}
              display={row.next_action_date ? formatDate(row.next_action_date, locale) : undefined}
              editor={{ type: "date" }}
              onSave={(v) => save({ next_action_date: v })}
            />
          </Section>

          {building && (
            <>
              <Section title={t("detail.buildingTitle")}>
                <Field label={t("fields.name")} value={building.name} editor={{ type: "text" }} onSave={(v) => save({ name: v })} />
                <Field
                  label={t("fields.kind")}
                  value={building.kind}
                  editor={{ type: "select", options: BUILDING_KINDS, label: (v) => t(`kind.${v}`), allowEmpty: false }}
                  onSave={(v) => save({ kind: v ?? "unknown" })}
                />
                <Field
                  label={t("fields.offers")}
                  value={building.offers}
                  editor={{ type: "select", options: OFFERS, label: (v) => t(`offers.${v}`), allowEmpty: false }}
                  onSave={(v) => save({ offers: v ?? "unknown" })}
                />
                <Field label={t("fields.units_estimate")} value={building.units_estimate} editor={{ type: "number" }} onSave={(v) => save({ units_estimate: v })} />
                <Field label={t("fields.shops_estimate")} value={building.shops_estimate} editor={{ type: "number" }} onSave={(v) => save({ shops_estimate: v })} />
                <Field label={t("fields.floors")} value={building.floors} editor={{ type: "number" }} onSave={(v) => save({ floors: v })} />
                <TriState label={t("fields.has_apartments")} value={building.has_apartments} onSave={(v) => save({ has_apartments: v })} />
                <TriState label={t("fields.has_shops")} value={building.has_shops} onSave={(v) => save({ has_shops: v })} />
                <TriState label={t("fields.has_offices")} value={building.has_offices} onSave={(v) => save({ has_offices: v })} />
              </Section>

              <Section title={t("detail.signTitle")}>
                <TriState label={t("fields.sign_present")} value={building.sign_present} onSave={(v) => save({ sign_present: v })} />
                <Field label={t("fields.sign_phone")} value={building.sign_phone} editor={{ type: "tel" }} onSave={(v) => save({ sign_phone: v })} />
                <Field label={t("fields.sign_phone_2")} value={building.sign_phone_2} editor={{ type: "tel" }} onSave={(v) => save({ sign_phone_2: v })} />
                <Field label={t("fields.sign_text")} value={building.sign_text} editor={{ type: "textarea", max: 1000 }} onSave={(v) => save({ sign_text: v })} />
                <Field label={t("fields.contact_name")} value={building.contact_name} editor={{ type: "text" }} onSave={(v) => save({ contact_name: v })} />
                <Field
                  label={t("fields.contact_role")}
                  value={building.contact_role}
                  editor={{ type: "select", options: CONTACT_ROLES, label: (v) => t(`role.${v}`) }}
                  onSave={(v) => save({ contact_role: v })}
                />
                <Field label={t("fields.company_name")} value={building.company_name} editor={{ type: "text" }} onSave={(v) => save({ company_name: v })} />
                <Field label={t("fields.cr_number")} value={building.cr_number} editor={{ type: "text", max: 40 }} onSave={(v) => save({ cr_number: v })} />
              </Section>
            </>
          )}

          {office && (
            <Section title={t("detail.officeTitle")}>
              <Field label={t("fields.name")} value={office.name} editor={{ type: "text" }} onSave={(v) => save({ name: v })} />
              <Field label={t("fields.phone")} value={office.phone} editor={{ type: "tel" }} onSave={(v) => save({ phone: v })} />
              <Field label={t("fields.phone_2")} value={office.phone_2} editor={{ type: "tel" }} onSave={(v) => save({ phone_2: v })} />
              <Field label={t("fields.contact_name")} value={office.contact_name} editor={{ type: "text" }} onSave={(v) => save({ contact_name: v })} />
              <Field
                label={t("fields.business_type")}
                value={office.business_type}
                editor={{ type: "select", options: BUSINESS_TYPES, label: (v) => t(`business.${v}`), allowEmpty: false }}
                onSave={(v) => save({ business_type: v ?? "unknown" })}
              />
              <Field
                label={t("fields.buildings_claimed")}
                value={office.buildings_claimed}
                editor={{ type: "number" }}
                onSave={(v) => save({ buildings_claimed: v })}
              />
            </Section>
          )}

          <ContactsSection
            contacts={contacts}
            onSave={saveContact}
            onDelete={deleteContact}
            onCall={(c, via) => {
              onVisit(selection, { kind: via, note: c.name })
              setAfterCall(true)
            }}
          />

          <Section title={t("detail.placeTitle")}>
            <Field label={t("fields.governorate")} value={row.governorate} editor={{ type: "text", max: 120 }} onSave={(v) => save({ governorate: v })} />
            <Field label={t("fields.wilayat")} value={row.wilayat} editor={{ type: "text", max: 120 }} onSave={(v) => save({ wilayat: v })} />
            <Field label={t("fields.area")} value={row.area} editor={{ type: "text", max: 120 }} onSave={(v) => save({ area: v })} />
            <Field label={t("fields.address_note")} value={row.address_note} editor={{ type: "textarea", max: 500 }} onSave={(v) => save({ address_note: v })} />
            <Field label={t("fields.notes")} value={row.notes} editor={{ type: "textarea" }} onSave={(v) => save({ notes: v })} />
          </Section>

          {view && view.same_phone.length > 0 && (
            <Section title={t("detail.samePhoneTitle", { count: view.same_phone.length })}>
              <p className="pb-2 text-sm text-muted-foreground">{t("detail.samePhoneBody")}</p>
              <ul className="flex flex-col gap-1.5">
                {view.same_phone.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => onSelect({ kind: b.t === "o" ? "office" : "building", id: b.id }, b)}
                      className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-start hover:bg-muted"
                    >
                      {b.t === "o" ? (
                        <BriefcaseIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <StatusDot status={b.status} />
                      )}
                      <span className="min-w-0 flex-1 truncate">{b.name || t("detail.unnamed")}</span>
                      <span className="flex gap-1.5 text-sm text-muted-foreground">
                        {b.area && <bdi>{b.area}</bdi>}
                        {b.area && b.units ? <span aria-hidden>·</span> : null}
                        {b.units ? <bdi>{t("detail.unitsShort", { n: b.units })}</bdi> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title={t("detail.mediaTitle")}>
            {building?.voice_note_path && view?.media[building.voice_note_path] && (
              <div className="flex flex-col gap-2 pb-3">
                <audio controls preload="none" src={view.media[building.voice_note_path]} className="w-full" />
                {building.voice_transcript ? (
                  <p className="rounded-xl bg-muted/70 p-3 text-[15px] leading-relaxed">{building.voice_transcript}</p>
                ) : (
                  <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                    <span>{t(`detail.transcript.${building.transcript_status}`)}</span>
                    {(building.transcript_status === "failed" || building.transcript_status === "unavailable") && online && !selection.pending && (
                      <Button type="button" size="sm" variant="secondary" onClick={retryTranscript}>
                        <RefreshCwIcon aria-hidden />
                        {t("detail.retry")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
            {row.photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2 pb-3">
                {row.photos.map((p) =>
                  view?.media[p] ? (
                    <a key={p} href={view.media[p]} target="_blank" rel="noopener noreferrer" className="block aspect-square overflow-hidden rounded-xl bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL (or the phone's own copy), not a static asset */}
                      <img src={view.media[p]} alt="" className="size-full object-cover" loading="lazy" />
                    </a>
                  ) : null
                )}
              </div>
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
                if (file) onAddPhoto(selection, file)
              }}
            />
            <Button type="button" variant="secondary" onClick={() => photoInput.current?.click()}>
              <ImagePlusIcon aria-hidden />
              {t("detail.addPhoto")}
            </Button>
          </Section>

          <Section title={t("detail.visitsTitle")}>
            <div className="flex gap-2 pb-3">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("detail.notePlaceholder")}
                maxLength={2000}
                className="min-w-0 flex-1 rounded-xl border border-input bg-card px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={note.trim().length === 0}
                onClick={() => {
                  // shown from the outbox the moment it is queued
                  onVisit(selection, { kind: "note", note: note.trim() })
                  setNote("")
                }}
              >
                {t("detail.addNote")}
              </Button>
            </div>
            <ol className="flex flex-col gap-2">
              {(view?.visits ?? []).map((v) => (
                <li key={v.id} className="flex gap-3 text-sm">
                  <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{formatDate(v.occurred_at, locale)}</span>
                  <span className="min-w-0">
                    <span className="font-medium">
                      {v.kind === "drive_by" && v.note === "pinned" ? t("visit.pinned") : t(`visit.${v.kind}`)}
                    </span>
                    {v.kind === "status" && v.note ? (
                      <span className="text-muted-foreground">
                        {" — "}
                        {v.note
                          .split(" → ")
                          .map((s) => (MAP_STATUSES as readonly string[]).includes(s) ? t(`status.${s as MapStatus}`) : s)
                          .join(" → ")}
                      </span>
                    ) : v.note && v.note !== "pinned" ? (
                      <span className="text-muted-foreground"> — {v.note}</span>
                    ) : null}
                    {v.outcome && <span className="text-muted-foreground"> · {t(`outcome.${v.outcome}`)}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Section>

          <div className="flex flex-col gap-2 pt-6">
            {row.prospect_id ? (
              <Button type="button" variant="secondary" asChild>
                <Link href={`/admin/prospects?open=${row.prospect_id}`}>
                  <UserPlusIcon aria-hidden />
                  {t("detail.openProspect")}
                </Link>
              </Button>
            ) : (
              <Button type="button" onClick={convert} loading={converting} disabled={!online || !reachable || selection.pending}>
                <UserPlusIcon aria-hidden />
                {t("detail.convert")}
              </Button>
            )}
            {!row.prospect_id && !reachable && <p className="text-center text-xs text-muted-foreground">{t("detail.convertNeedsPhone")}</p>}
            {!row.prospect_id && reachable && selection.pending && (
              <p className="text-center text-xs text-muted-foreground">{t("detail.convertAfterSend")}</p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="secondary" onClick={() => onMove(selection, row)}>
                <MoveIcon aria-hidden />
                {t("detail.move")}
              </Button>
              <Button
                type="button"
                variant={confirmDelete ? "danger" : "secondary"}
                onClick={() => (confirmDelete ? (selection.pending ? onDiscardPending(selection) : onDelete(selection)) : setConfirmDelete(true))}
              >
                <Trash2Icon aria-hidden />
                {confirmDelete ? t("detail.deleteConfirm") : t("detail.delete")}
              </Button>
            </div>
            <p className="pt-2 text-center text-xs text-muted-foreground">
              {t("detail.pinnedOn", { date: formatDate(row.created_at, locale) })}
              {building ? ` · ${t(`method.${building.capture_method}`)}` : ""}
              {row.gps_accuracy_m !== null ? ` · ±${formatNumber(row.gps_accuracy_m, locale, 0)} ${t("metres")}` : ""}
            </p>
          </div>
        </div>
      )}
    </MapSheet>
  )
}
