"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { MailIcon, MessageCircleIcon, PencilIcon, PhoneIcon, PlusIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { telUrl, whatsappUrl } from "@/lib/map/geo"
import { isEmail, PERSON_ROLES, type MapContact, type PersonRole } from "@/lib/map/types"
import { cn } from "@/lib/utils"

import { newId } from "./outbox"

type Draft = { id: string; name: string; role: PersonRole; phone: string; phone_2: string; email: string; notes: string }

const toDraft = (c?: MapContact): Draft => ({
  id: c?.id ?? newId(),
  name: c?.name ?? "",
  role: c?.role ?? "unknown",
  phone: c?.phone ?? "",
  phone_2: c?.phone_2 ?? "",
  email: c?.email ?? "",
  notes: c?.notes ?? "",
})

const fromDraft = (d: Draft): MapContact => ({
  id: d.id,
  name: d.name.trim() || null,
  role: d.role,
  phone: d.phone.trim() || null,
  phone_2: d.phone_2.trim() || null,
  email: d.email.trim().toLowerCase() || null,
  notes: d.notes.trim() || null,
})

/**
 * THE PEOPLE BEHIND A PIN (0070): an office has a manager and an agent, a
 * building an owner, a caretaker and the office that lets it — each with
 * their own numbers and email. Every number here counts as the pin's number
 * (the call list, search, the same-owner link, the prospect it becomes).
 */
export function ContactsSection({
  contacts,
  onSave,
  onDelete,
  onCall,
}: {
  contacts: MapContact[]
  onSave: (contact: MapContact) => void
  onDelete: (id: string) => void
  /** absent while the pin is still being captured: there is nothing to log a call on yet */
  onCall?: (contact: MapContact, via: "call" | "whatsapp") => void
}) {
  const t = useTranslations("admin.map.contacts")
  const tr = useTranslations("admin.map.contactRole")
  const [editing, setEditing] = useState<Draft | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const input =
    "w-full rounded-xl border border-input bg-card px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"

  const save = () => {
    if (!editing) return
    const contact = fromDraft(editing)
    if (!contact.name && !contact.phone && !contact.phone_2 && !contact.email) {
      setError(t("empty"))
      return
    }
    if (contact.email && !isEmail(contact.email)) {
      setError(t("badEmail"))
      return
    }
    onSave(contact)
    setEditing(null)
    setError(null)
  }

  return (
    <section className="flex flex-col pt-4">
      <h3 className="pb-1 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase">{t("title")}</h3>

      {contacts.length === 0 && !editing && <p className="pb-2 text-sm text-muted-foreground">{t("none")}</p>}

      <ul className="flex flex-col gap-2">
        {contacts.map((c) =>
          editing?.id === c.id ? null : (
            <li key={c.id} className="flex flex-col gap-2 rounded-2xl border border-border p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name || t("unnamed")}</p>
                  <p className="text-sm text-muted-foreground">{tr(c.role)}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(toDraft(c))
                      setError(null)
                    }}
                    className="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                    aria-label={t("edit")}
                  >
                    <PencilIcon className="size-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (armed === c.id) {
                        onDelete(c.id)
                        setArmed(null)
                      } else setArmed(c.id)
                    }}
                    className={cn(
                      "inline-flex h-9 items-center justify-center gap-1 rounded-full px-2 text-muted-foreground hover:bg-muted",
                      armed === c.id && "text-destructive-ink"
                    )}
                    aria-label={t("delete")}
                  >
                    <Trash2Icon className="size-4" aria-hidden />
                    {armed === c.id && <span className="text-xs">{t("deleteConfirm")}</span>}
                  </button>
                </div>
              </div>
              {[c.phone, c.phone_2].filter((p): p is string => Boolean(p)).map((phone) => (
                <div key={phone} className="flex items-center gap-2">
                  <span dir="ltr" className="min-w-0 flex-1 truncate text-sm tabular-nums">
                    {phone}
                  </span>
                  {onCall && (
                    <Button type="button" size="sm" asChild>
                      <a href={telUrl(phone)} onClick={() => onCall(c, "call")}>
                        <PhoneIcon aria-hidden />
                        {t("call")}
                      </a>
                    </Button>
                  )}
                  {onCall && whatsappUrl(phone) && (
                    <Button type="button" size="sm" variant="secondary" asChild>
                      <a href={whatsappUrl(phone) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={() => onCall(c, "whatsapp")}>
                        <MessageCircleIcon aria-hidden />
                        {t("whatsapp")}
                      </a>
                    </Button>
                  )}
                </div>
              ))}
              {c.email && (
                <a href={`mailto:${c.email}`} dir="ltr" className="inline-flex items-center gap-2 text-sm text-brand-ink hover:underline">
                  <MailIcon className="size-4" aria-hidden />
                  {c.email}
                </a>
              )}
              {c.notes && <p className="text-sm text-muted-foreground">{c.notes}</p>}
            </li>
          )
        )}
      </ul>

      {editing ? (
        <div className="mt-2 flex flex-col gap-2 rounded-2xl border border-border p-3">
          <input className={input} placeholder={t("name")} value={editing.name} autoFocus onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          <select
            className={input}
            value={editing.role}
            onChange={(e) => setEditing({ ...editing, role: e.target.value as PersonRole })}
            aria-label={t("role")}
          >
            {PERSON_ROLES.map((r) => (
              <option key={r} value={r}>
                {tr(r)}
              </option>
            ))}
          </select>
          <input
            className={input}
            placeholder={t("phone")}
            dir="ltr"
            inputMode="tel"
            value={editing.phone}
            onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
          />
          <input
            className={input}
            placeholder={t("phone2")}
            dir="ltr"
            inputMode="tel"
            value={editing.phone_2}
            onChange={(e) => setEditing({ ...editing, phone_2: e.target.value })}
          />
          <input
            className={input}
            placeholder={t("email")}
            dir="ltr"
            type="email"
            inputMode="email"
            value={editing.email}
            onChange={(e) => setEditing({ ...editing, email: e.target.value })}
          />
          <textarea
            className={cn(input, "min-h-16")}
            placeholder={t("notes")}
            value={editing.notes}
            maxLength={1000}
            onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
          />
          {error && <p className="text-sm text-destructive-ink">{error}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEditing(null)
                setError(null)
              }}
            >
              {t("cancel")}
            </Button>
            <Button type="button" onClick={save}>
              {t("save")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          className="mt-2 self-start"
          onClick={() => {
            setEditing(toDraft())
            setError(null)
          }}
        >
          <PlusIcon aria-hidden />
          {t("add")}
        </Button>
      )}
    </section>
  )
}
