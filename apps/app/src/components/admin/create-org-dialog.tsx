"use client"

import { useRef, useState, useTransition } from "react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

import { createOrganization } from "./actions"

/**
 * Create an organisation (§11). A native <dialog> for the focus trap and
 * Escape; the server action validates the slug against the organisations CHECK
 * constraint and redirects to the new org on success, so a duplicate or badly
 * formed slug returns here as an error rather than being second-guessed.
 */
export function CreateOrgDialog() {
  const t = useTranslations("admin.create")
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const open = () => {
    setError(null)
    dialogRef.current?.showModal()
  }
  const close = () => dialogRef.current?.close()

  const submit = () => {
    const form = formRef.current
    if (!form) return
    const data = new FormData(form)
    setError(null)
    startTransition(async () => {
      const result = await createOrganization(data)
      // A success redirects and never returns; only a failure lands here.
      if (result && result.ok === false) {
        setError(result.error === "fields" ? t("fieldsRequired") : t("error"))
      }
    })
  }

  const fieldClass = "flex flex-col gap-1.5"
  const labelClass = "text-sm font-medium"

  return (
    <>
      <Button type="button" variant="default" size="sm" onClick={open}>
        {t("submit")}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(32rem,92vw)] rounded-lg border border-border bg-card p-0",
          "text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
        onClose={() => setError(null)}
      >
        <form
          ref={formRef}
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <h2 className="heading text-base">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("description")}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className={fieldClass}>
              <label htmlFor="create-name-en" className={labelClass}>
                {t("nameEn")}
              </label>
              <Input id="create-name-en" name="nameEn" required dir="ltr" />
            </div>
            <div className={fieldClass}>
              <label htmlFor="create-name-ar" className={labelClass}>
                {t("nameAr")}
              </label>
              <Input id="create-name-ar" name="nameAr" required dir="rtl" />
            </div>
          </div>

          <div className={fieldClass}>
            <label htmlFor="create-slug" className={labelClass}>
              {t("slug")}
            </label>
            <Input
              id="create-slug"
              name="slug"
              required
              dir="ltr"
              inputMode="url"
              pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?"
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-xs text-muted-foreground">{t("slugHint")}</p>
          </div>

          <fieldset className={fieldClass}>
            <legend className={labelClass}>{t("language")}</legend>
            <div className="flex gap-4 pt-1 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="language"
                  value="en"
                  defaultChecked
                />
                {t("languageEnglish")}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="language" value="ar" />
                {t("languageArabic")}
              </label>
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={close}
              disabled={pending}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" variant="default" size="sm" disabled={pending}>
              {pending ? t("creating") : t("submit")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  )
}
