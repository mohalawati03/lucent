"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { CheckIcon, MapPinIcon, PencilIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { EmptyState } from "@/components/shared/empty-state"
import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { formatDate } from "@/lib/format"
import { BUILDING_KINDS, OFFERS, POOR_ACCURACY_M, type BuildingRow } from "@/lib/map/types"
import { cn } from "@/lib/utils"

import { StatusDot } from "./status-ui"

type Form = {
  name: string
  kind: string
  offers: string
  units_estimate: string
  shops_estimate: string
  floors: string
  sign_phone: string
  sign_phone_2: string
  contact_name: string
  sign_present: string
  has_shops: string
  has_apartments: string
  notes: string
  voice_transcript: string
}

const tri = (v: boolean | null) => (v === true ? "yes" : v === false ? "no" : "")
const fromTri = (v: string) => (v === "yes" ? true : v === "no" ? false : null)

const toForm = (r: BuildingRow): Form => ({
  name: r.name ?? "",
  kind: r.kind,
  offers: r.offers,
  units_estimate: r.units_estimate?.toString() ?? "",
  shops_estimate: r.shops_estimate?.toString() ?? "",
  floors: r.floors?.toString() ?? "",
  sign_phone: r.sign_phone ?? "",
  sign_phone_2: r.sign_phone_2 ?? "",
  contact_name: r.contact_name ?? "",
  sign_present: tri(r.sign_present),
  has_shops: tri(r.has_shops),
  has_apartments: tri(r.has_apartments),
  notes: r.notes ?? "",
  voice_transcript: r.voice_transcript ?? "",
})

/** Only what changed travels, so a confirm never overwrites a field nobody touched. */
const diff = (before: Form, after: Form): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(after) as (keyof Form)[]) {
    if (after[key] === before[key]) continue
    const v = after[key].trim()
    if (key === "units_estimate" || key === "shops_estimate" || key === "floors") {
      out[key] = v === "" ? null : Math.max(0, Math.round(Number(v)) || 0)
    } else if (key === "sign_present" || key === "has_shops" || key === "has_apartments") {
      out[key] = fromTri(v)
    } else {
      out[key] = v === "" ? null : v
    }
  }
  return out
}

/**
 * The queue itself: the list on one side, the selected capture on the other,
 * its evidence (what was said, what was photographed) beside the fields that
 * evidence filled. Keyboard: Enter confirms (Ctrl+Enter inside a text box),
 * E edits, D deletes (press twice), J/K or the arrows move.
 */
export function ReviewQueue({ rows: initial, media }: { rows: BuildingRow[]; media: Record<string, string> }) {
  const t = useTranslations("admin.mapReview")
  const tm = useTranslations("admin.map")
  const locale = useLocale() as Locale
  const [rows, setRows] = useState(initial)
  const [index, setIndex] = useState(0)
  const [form, setForm] = useState<Form | null>(initial[0] ? toForm(initial[0]) : null)
  const [busy, setBusy] = useState(false)
  const [armedDelete, setArmedDelete] = useState(false)
  const firstField = useRef<HTMLInputElement>(null)

  const current = rows[index] ?? null
  const before = useMemo(() => (current ? toForm(current) : null), [current])

  const go = useCallback(
    (next: number) => {
      const i = Math.max(0, Math.min(rows.length - 1, next))
      setIndex(i)
      setForm(rows[i] ? toForm(rows[i]) : null)
      setArmedDelete(false)
    },
    [rows]
  )

  const drop = useCallback(
    (id: string) => {
      const remaining = rows.filter((r) => r.id !== id)
      const i = Math.min(index, remaining.length - 1)
      setRows(remaining)
      setIndex(Math.max(0, i))
      setForm(remaining[Math.max(0, i)] ? toForm(remaining[Math.max(0, i)]) : null)
      setArmedDelete(false)
    },
    [rows, index]
  )

  const confirm = useCallback(async () => {
    if (!current || !form || !before || busy) return
    setBusy(true)
    try {
      const res = await fetch("/admin/map/api/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "building", id: current.id, patch: { ...diff(before, form), reviewed: true } }),
      })
      if (!res.ok) throw new Error(String(res.status))
      toast.success(t("confirmed"))
      drop(current.id)
    } catch {
      toast.error(t("failed"))
    } finally {
      setBusy(false)
    }
  }, [current, form, before, busy, drop, t])

  const remove = useCallback(async () => {
    if (!current || busy) return
    if (!armedDelete) {
      setArmedDelete(true)
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/admin/map/api/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "building", id: current.id }),
      })
      if (!res.ok) throw new Error(String(res.status))
      toast(t("deleted"))
      drop(current.id)
    } catch {
      toast.error(t("failed"))
    } finally {
      setBusy(false)
    }
  }, [current, busy, armedDelete, drop, t])

  const retranscribe = async () => {
    if (!current) return
    const res = await fetch("/admin/map/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: current.id }),
    })
    const json = (await res.json().catch(() => ({}))) as { status?: string }
    toast(json.status === "done" ? tm("detail.transcribed") : json.status === "unavailable" ? tm("detail.transcriptUnavailable") : tm("detail.transcriptFailed"))
    if (json.status === "done") window.location.reload()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT"
      if (e.key === "Enter" && (!typing || e.ctrlKey || e.metaKey || target.tagName === "INPUT")) {
        e.preventDefault()
        void confirm()
        return
      }
      if (typing) return
      if (e.key === "e" || e.key === "E") {
        e.preventDefault()
        firstField.current?.focus()
      } else if (e.key === "d" || e.key === "D" || e.key === "Delete") {
        e.preventDefault()
        void remove()
      } else if (e.key === "j" || e.key === "J" || e.key === "ArrowDown") {
        e.preventDefault()
        go(index + 1)
      } else if (e.key === "k" || e.key === "K" || e.key === "ArrowUp") {
        e.preventDefault()
        go(index - 1)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [confirm, remove, go, index])

  if (rows.length === 0 || !current || !form) {
    return <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
  }

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => (f ? { ...f, [key]: e.target.value } : f))
  const input =
    "w-full rounded-xl border border-input bg-card px-3 py-2 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
  const label = "flex flex-col gap-1 text-[13px] text-muted-foreground"

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <ol className="flex max-h-[70vh] flex-col gap-1.5 overflow-y-auto pe-1" aria-label={t("listLabel")}>
        {rows.map((r, i) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => go(i)}
              className={cn(
                "flex w-full flex-col gap-0.5 rounded-xl border px-3 py-2.5 text-start",
                i === index ? "border-transparent bg-ink text-ink-foreground" : "border-border bg-card hover:bg-muted"
              )}
            >
              <span className="flex items-center gap-2 font-medium">
                <StatusDot status={r.status} />
                <span className="truncate">{r.name || tm("detail.unnamed")}</span>
              </span>
              <span className={cn("truncate text-xs", i === index ? "opacity-80" : "text-muted-foreground")}>
                {[tm(`method.${r.capture_method}`), r.area, formatDate(r.created_at, locale)].filter(Boolean).join(" · ")}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <article className="flex flex-col gap-4 rounded-[1.25rem] border border-border bg-card p-4 sm:p-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <h2 className="text-lg font-semibold">{current.name || tm("detail.unnamed")}</h2>
            <p className="text-sm text-muted-foreground">
              {[current.area, current.wilayat, current.governorate].filter(Boolean).join(" · ") || t("noPlace")}
              {current.gps_accuracy_m !== null && current.gps_accuracy_m > POOR_ACCURACY_M
                ? ` · ${tm("detail.roughLocation", { m: Math.round(current.gps_accuracy_m) })}`
                : ""}
            </p>
          </div>
          <span className="text-sm tabular-nums text-muted-foreground">
            {t("position", { n: index + 1, total: rows.length })}
          </span>
        </header>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {/* the evidence */}
          <section className="flex flex-col gap-3">
            {current.voice_note_path && media[current.voice_note_path] && (
              <audio controls preload="none" src={media[current.voice_note_path]} className="w-full" />
            )}
            <label className={label}>
              {t("transcript")}
              <textarea className={cn(input, "min-h-28")} value={form.voice_transcript} onChange={set("voice_transcript")} />
            </label>
            {current.voice_note_path && current.transcript_status !== "done" && (
              <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                <span>{tm(`detail.transcript.${current.transcript_status}`)}</span>
                <Button type="button" size="sm" variant="secondary" onClick={retranscribe}>
                  <RefreshCwIcon aria-hidden />
                  {tm("detail.retry")}
                </Button>
              </div>
            )}
            {current.photos.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {current.photos.map((p) =>
                  media[p] ? (
                    <a key={p} href={media[p]} target="_blank" rel="noopener noreferrer" className="block aspect-[4/3] overflow-hidden rounded-xl bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                      <img src={media[p]} alt="" className="size-full object-cover" />
                    </a>
                  ) : null
                )}
              </div>
            )}
            <Button type="button" variant="secondary" asChild>
              <Link href={`/admin/map?pin=${current.id}&lat=${current.lat}&lng=${current.lng}`}>
                <MapPinIcon aria-hidden />
                {t("openOnMap")}
              </Link>
            </Button>
          </section>

          {/* the fields it filled */}
          <section className="grid grid-cols-2 gap-3">
            <label className={cn(label, "col-span-2")}>
              {tm("fields.name")}
              <input ref={firstField} className={input} value={form.name} onChange={set("name")} />
            </label>
            <label className={label}>
              {tm("fields.kind")}
              <select className={input} value={form.kind} onChange={set("kind")}>
                {BUILDING_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {tm(`kind.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              {tm("fields.offers")}
              <select className={input} value={form.offers} onChange={set("offers")}>
                {OFFERS.map((o) => (
                  <option key={o} value={o}>
                    {tm(`offers.${o}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              {tm("fields.sign_phone")}
              <input className={input} dir="ltr" inputMode="numeric" value={form.sign_phone} onChange={set("sign_phone")} />
            </label>
            <label className={label}>
              {tm("fields.sign_phone_2")}
              <input className={input} dir="ltr" inputMode="numeric" value={form.sign_phone_2} onChange={set("sign_phone_2")} />
            </label>
            <label className={label}>
              {tm("fields.units_estimate")}
              <input className={input} dir="ltr" inputMode="numeric" value={form.units_estimate} onChange={set("units_estimate")} />
            </label>
            <label className={label}>
              {tm("fields.shops_estimate")}
              <input className={input} dir="ltr" inputMode="numeric" value={form.shops_estimate} onChange={set("shops_estimate")} />
            </label>
            <label className={label}>
              {tm("fields.floors")}
              <input className={input} dir="ltr" inputMode="numeric" value={form.floors} onChange={set("floors")} />
            </label>
            <label className={label}>
              {tm("fields.contact_name")}
              <input className={input} value={form.contact_name} onChange={set("contact_name")} />
            </label>
            {(["sign_present", "has_apartments", "has_shops"] as const).map((key) => (
              <label key={key} className={label}>
                {tm(`fields.${key}`)}
                <select className={input} value={form[key]} onChange={set(key)}>
                  <option value="">{tm("detail.unknown")}</option>
                  <option value="yes">{tm("detail.yes")}</option>
                  <option value="no">{tm("detail.no")}</option>
                </select>
              </label>
            ))}
            <label className={cn(label, "col-span-2")}>
              {tm("fields.notes")}
              <textarea className={cn(input, "min-h-20")} value={form.notes} onChange={set("notes")} />
            </label>
          </section>
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button type="button" onClick={() => void confirm()} loading={busy}>
            <CheckIcon aria-hidden />
            {t("confirm")}
            <kbd className="ms-1 rounded border border-current/30 px-1 text-[11px] opacity-70">Enter</kbd>
          </Button>
          <Button type="button" variant="secondary" onClick={() => firstField.current?.focus()}>
            <PencilIcon aria-hidden />
            {t("edit")}
            <kbd className="ms-1 rounded border border-current/30 px-1 text-[11px] opacity-70">E</kbd>
          </Button>
          <Button type="button" variant={armedDelete ? "danger" : "secondary"} onClick={() => void remove()} disabled={busy}>
            <Trash2Icon aria-hidden />
            {armedDelete ? t("deleteConfirm") : t("delete")}
            <kbd className="ms-1 rounded border border-current/30 px-1 text-[11px] opacity-70">D</kbd>
          </Button>
          <span className="ms-auto text-xs text-muted-foreground">{t("keys")}</span>
        </footer>
      </article>
    </div>
  )
}
