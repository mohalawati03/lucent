"use client"

import { useEffect, useId, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import type { Prospect } from "@/lib/admin-prospects"
import { cn } from "@/lib/utils"

import { deleteProspect, saveProspect, type ProspectFields } from "./prospect-actions"

/*
 * One prospect, added by hand or worked on (0052). The same native <dialog>,
 * field dress and quiet error line as the referral programme's dialogs. The
 * enquiry's own words (the website form's message) are shown read-only above
 * the founder's notes, so what the prospect said and what Lucent wrote about
 * them never mix.
 */

const STAGES = ["lead", "contacted", "demo", "proposal", "won", "lost"] as const
const SOURCES = ["website", "instagram", "call_in", "whatsapp", "referral", "walk_in", "field_map", "other"] as const
const PLANS = ["sales", "rental", "unknown"] as const
const SYSTEMS = ["excel", "notebook", "software", "nothing"] as const

const fieldClass = cn(
  "w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm outline-none transition-colors",
  "placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
)

const blank = (): ProspectFields => ({
  name: "",
  office_name: "",
  phone: "",
  email: "",
  area: "",
  unit_count: "",
  plan_interest: "unknown",
  current_system: "",
  source: "call_in",
  stage: "lead",
  next_action_date: "",
  notes: "",
})

const fromProspect = (p: Prospect): ProspectFields => ({
  name: p.name,
  office_name: p.office_name ?? "",
  phone: p.phone ?? "",
  email: p.email ?? "",
  area: p.area ?? "",
  unit_count: p.unit_count === null ? "" : String(p.unit_count),
  plan_interest: p.plan_interest ?? "unknown",
  current_system: p.current_system ?? "",
  source: p.source,
  stage: p.stage,
  next_action_date: p.next_action_date ?? "",
  notes: p.notes ?? "",
})

export function ProspectDialog({
  prospect,
  triggerLabel,
  triggerVariant = "ghost",
  defaultOpen = false,
}: {
  /** null: a new prospect, added by hand */
  prospect: Prospect | null
  triggerLabel: string
  triggerVariant?: "default" | "ghost" | "outline"
  /** opened on arrival — the notification's link names the prospect */
  defaultOpen?: boolean
}) {
  const t = useTranslations("admin.prospects")
  const tActions = useTranslations("admin.actions")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [fields, setFields] = useState<ProspectFields>(() =>
    prospect ? fromProspect(prospect) : blank()
  )
  const [error, setError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [pending, start] = useTransition()

  const open = () => {
    setFields(prospect ? fromProspect(prospect) : blank())
    setError(null)
    setConfirmingDelete(false)
    dialogRef.current?.showModal()
  }

  // Opened on arrival from a notification's link. The fields already hold
  // this prospect (useState's initialiser), so showing the dialog is all.
  useEffect(() => {
    if (defaultOpen) dialogRef.current?.showModal()
  }, [defaultOpen])

  const set = (key: keyof ProspectFields) => (
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => setFields((current) => ({ ...current, [key]: event.target.value }))

  const errorText = (code: string | undefined) =>
    code === "twoFactor"
      ? tActions("twoFactor")
      : code === "name"
        ? t("errors.name")
        : code === "contact"
          ? t("errors.contact")
          : code === "email"
            ? t("errors.email")
            : tActions("error")

  const submit = () =>
    start(async () => {
      const result = await saveProspect(prospect?.id ?? null, fields)
      if (!result.ok) {
        setError(errorText(result.error))
        return
      }
      dialogRef.current?.close()
      router.refresh()
    })

  const remove = () =>
    start(async () => {
      if (!prospect) return
      const result = await deleteProspect(prospect.id)
      if (!result.ok) {
        setError(errorText(result.error))
        return
      }
      dialogRef.current?.close()
      router.refresh()
    })

  const text = (key: keyof ProspectFields, opts?: { type?: string; dir?: "ltr"; inputMode?: "numeric" | "tel" | "email" }) => (
    <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-${key}`}>
      {t(`fields.${key}`)}
      <input
        id={`${id}-${key}`}
        type={opts?.type ?? "text"}
        dir={opts?.dir ?? "auto"}
        inputMode={opts?.inputMode}
        value={fields[key]}
        onChange={set(key)}
        className={fieldClass}
      />
    </label>
  )

  const choice = (key: keyof ProspectFields, values: readonly string[], optional: boolean, hint?: string) => (
    <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-${key}`}>
      {t(`fields.${key}`)}
      <select id={`${id}-${key}`} value={fields[key]} onChange={set(key)} className={fieldClass}>
        {optional ? <option value="">—</option> : null}
        {values.map((value) => (
          <option key={value} value={value}>
            {t(`${key}.${value}`)}
          </option>
        ))}
      </select>
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  )

  return (
    <>
      <Button type="button" variant={triggerVariant} size="sm" onClick={open}>
        {triggerLabel}
      </Button>
      <dialog
        ref={dialogRef}
        /* text-start: the dialog lives in the row's end-aligned last cell and
           would otherwise inherit that alignment for every label inside it */
        className="m-auto max-h-[92svh] w-[min(40rem,94vw)] overflow-y-auto rounded-lg border border-border bg-card p-0 text-start text-card-foreground shadow-lg backdrop:bg-foreground/40"
      >
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <h2 className="heading text-base">{prospect ? prospect.name : t("addTitle")}</h2>

          {prospect?.message ? (
            <div className="rounded-md bg-muted/60 px-3 py-2.5 text-sm">
              <p className="text-xs font-medium text-muted-foreground">{t("theirMessage")}</p>
              {/* dir=auto: the prospect wrote in whichever language they
                  wrote in, whatever language the desk is in */}
              <p dir="auto" className="mt-1 whitespace-pre-line">
                {prospect.message}
              </p>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            {text("name")}
            {text("office_name")}
            {text("phone", { type: "tel", dir: "ltr", inputMode: "tel" })}
            {text("email", { type: "email", dir: "ltr", inputMode: "email" })}
            {text("area")}
            {text("unit_count", { dir: "ltr", inputMode: "numeric" })}
            {choice("plan_interest", PLANS, false, t("planQuestion"))}
            {choice("current_system", SYSTEMS, true)}
            {choice("source", SOURCES, false)}
            {choice("stage", STAGES, false)}
            {text("next_action_date", { type: "date", dir: "ltr" })}
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-notes`}>
            {t("fields.notes")}
            <textarea
              id={`${id}-notes`}
              dir="auto"
              rows={3}
              value={fields.notes}
              onChange={set("notes")}
              className={cn(fieldClass, "resize-y")}
            />
          </label>

          {error ? (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          ) : null}

          {/* pinned to the dialog's foot: on a laptop the form is taller than
              the screen, and Save must never scroll out of reach */}
          <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3">
            {prospect ? (
              confirmingDelete ? (
                <span className="flex items-center gap-2 text-xs">
                  {t("deleteConfirm")}
                  <Button type="button" variant="destructive" size="sm" onClick={remove} disabled={pending}>
                    {t("delete")}
                  </Button>
                </span>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive-ink"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={pending}
                >
                  {t("delete")}
                </Button>
              )
            ) : (
              <span />
            )}
            <span className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => dialogRef.current?.close()}
                disabled={pending}
              >
                {tActions("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? tActions("saving") : t("save")}
              </Button>
            </span>
          </div>
        </form>
      </dialog>
    </>
  )
}
