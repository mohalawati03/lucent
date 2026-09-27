"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon, MessageCircleIcon } from "lucide-react"

import { DashCard, DashCardHeader } from "@/components/property/dashboard/shell/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/**
 * ONE COPYABLE VALUE, in the product's own field (founder, 2026-09-28: "make
 * it look professional similar to other fields"). The settings team page's
 * invitation link is the model: the platform's Label over its Input, read-only
 * and select-on-focus, with an outline Copy button of the same height beside
 * it — so the partner's link reads as a field of the app, not a panel of its
 * own.
 */
const CopyField = ({
  id,
  label,
  value,
  copyLabel,
  copyAria,
  copiedLabel,
  className,
}: {
  id: string
  label: string
  value: string
  copyLabel: string
  /** The button's full name for a screen reader ("Copy link"). */
  copyAria: string
  copiedLabel: string
  className?: string
}) => {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* clipboard refused (an old browser, an insecure origin): the field
         selects itself on focus, so the value is still copyable by hand */
    }
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          value={value}
          readOnly
          dir="ltr"
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={copy}
          aria-label={copied ? copiedLabel : copyAria}
          className="shrink-0"
        >
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied ? copiedLabel : copyLabel}
        </Button>
      </div>
      <span aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ""}
      </span>
    </div>
  )
}

/**
 * The partner's link and code — the two things they hand out — and the one
 * place most of these introductions actually happen, WhatsApp. Drawn as a
 * dashboard card: the DashCard plane and its 20px title, then two ordinary
 * fields and one outline button.
 */
export const LinkCard = ({
  link,
  code,
  labels,
  className,
}: {
  link: string
  code: string
  labels: {
    title: string
    body: string
    link: string
    code: string
    copy: string
    copyLink: string
    copyCode: string
    copied: string
    whatsapp: string
    whatsappText: string
    /** How long a first visit stays credited to the partner. */
    window: string
  }
  className?: string
}) => (
  <DashCard as="section" aria-labelledby="partner-link-heading" className={cn("gap-5 p-5", className)}>
    <div className="flex flex-col gap-1">
      <DashCardHeader id="partner-link-heading" title={labels.title} />
      <p className="text-sm text-muted-foreground">{labels.body}</p>
    </div>

    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
      <CopyField
        id="partner-link"
        label={labels.link}
        value={link}
        copyLabel={labels.copy}
        copyAria={labels.copyLink}
        copiedLabel={labels.copied}
      />
      <CopyField
        id="partner-code"
        label={labels.code}
        value={code}
        copyLabel={labels.copy}
        copyAria={labels.copyCode}
        copiedLabel={labels.copied}
      />
    </div>

    {/* the card's one solid action: most introductions happen on WhatsApp */}
    <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button asChild>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(labels.whatsappText)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircleIcon aria-hidden />
          {labels.whatsapp}
        </a>
      </Button>
      <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">{labels.window}</p>
    </div>
  </DashCard>
)
