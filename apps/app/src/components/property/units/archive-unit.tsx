"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown"
import { Label } from "@/components/ui/label"
import { Modal } from "@/components/ui/modal"
import { RadioField, RadioGroup } from "@/components/ui/radio"
import { Textarea } from "@/components/ui/textarea"

import { archiveUnit, unarchiveUnit } from "./actions"

/**
 * Archive or restore a unit, from the record page's menu (0051). Archiving is
 * the office's own housekeeping (0071): the unit leaves the working view and
 * keeps its whole history, and nothing about the subscription changes. The
 * reason is optional. The database refuses a unit with an active tenancy, an
 * open sale listing, or payments still scheduled — cheques, instalments, rent
 * — because archiving would hide them, and the dialog says which, so the
 * office knows what to finish first. Restoring is one click.
 *
 * The reason dialog lives OUTSIDE the menu (ArchiveUnitDialog, rendered by the
 * page): a dialog mounted inside a dropdown would unmount the moment the menu
 * closed. The menu item only asks it to open.
 */

const OPEN_EVENT = "lucent:archive-unit"

export const ArchiveUnit = ({ id, archived }: { id: string; archived: boolean }) => {
  const t = useTranslations("property.units.archive")
  const router = useRouter()
  const [pending, start] = useTransition()

  const restore = () =>
    start(async () => {
      const result = await unarchiveUnit(id)
      if (!result.ok) {
        toast.error(t("failed"))
        return
      }
      toast.success(t("restored"))
      router.refresh()
    })

  return (
    <DropdownMenuItem
      disabled={pending}
      icon={archived ? <ArchiveRestoreIcon aria-hidden /> : <ArchiveIcon aria-hidden />}
      onSelect={(event) => {
        if (archived) {
          event.preventDefault()
          restore()
          return
        }
        // after the menu has closed and handed focus back, so the dialog's
        // own focus trap is the last word
        window.setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id })), 0)
      }}
    >
      {archived ? t("restore") : t("archive")}
    </DropdownMenuItem>
  )
}

const REASONS = ["sold_paid", "withdrawn", "exclusivity", "not_managed", "other"] as const
type ReasonCode = (typeof REASONS)[number]

export const ArchiveUnitDialog = ({ id }: { id: string }) => {
  const t = useTranslations("property.units.archive")
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState<ReasonCode | null>(null)
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const onOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) return
      setCode(null)
      setNote("")
      setError(null)
      setOpen(true)
    }
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [id])

  const trimmed = note.trim()
  // a reason is the office's own note: none at all is fine, "something else" says what
  const ready = code !== "other" || trimmed.length > 0

  const submit = () =>
    start(async () => {
      // The reason is kept in the words the office chose, in its own language.
      const reason =
        code === null || code === "other"
          ? trimmed
          : trimmed
            ? `${t(`reasons.${code}`)} — ${trimmed}`
            : t(`reasons.${code}`)
      const result = await archiveUnit(id, reason)
      if (!result.ok) {
        setError(t(`refused.${result.reason}`, { count: result.count, n: String(result.count) }))
        return
      }
      setOpen(false)
      toast.success(t("archived"))
      router.refresh()
    })

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={t("dialogTitle")}
      description={t("dialogBody")}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button type="button" onClick={submit} loading={pending} disabled={!ready}>
            {t("confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <RadioGroup
          value={code ?? ""}
          onValueChange={(value) => {
            setCode(value as ReasonCode)
            setError(null)
          }}
          aria-label={t("reasonLabel")}
        >
          {REASONS.map((reason) => (
            <RadioField key={reason} value={reason} label={t(`reasons.${reason}`)} labelClassName="font-normal" />
          ))}
        </RadioGroup>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="archive-note">{code === "other" ? t("noteRequired") : t("noteOptional")}</Label>
          <Textarea
            id="archive-note"
            value={note}
            maxLength={400}
            rows={2}
            onChange={(event) => {
              setNote(event.target.value)
              setError(null)
            }}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive-ink">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
