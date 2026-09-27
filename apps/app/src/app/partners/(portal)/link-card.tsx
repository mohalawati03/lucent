"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon, MessageCircleIcon } from "lucide-react"

import { DashCard, DashCardHeader } from "@/components/property/dashboard/shell/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/**
 * The partner's link and code, with the three things a partner does with
 * them: copy the link, copy the code, send it on WhatsApp (where most of
 * these introductions actually happen). Drawn as a dashboard card — the
 * DashCard plane, its 20px title, the product's own read-only field and
 * buttons — so it reads as part of the platform rather than beside it.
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
    copyLink: string
    copyCode: string
    copied: string
    whatsapp: string
    whatsappText: string
    /** How long a first visit stays credited to the partner. */
    window: string
  }
  className?: string
}) => {
  const [copied, setCopied] = useState<"link" | "code" | null>(null)

  const copy = async (what: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(what === "link" ? link : code)
      setCopied(what)
      window.setTimeout(() => setCopied((current) => (current === what ? null : current)), 1800)
    } catch {
      /* clipboard refused (an old browser, an insecure origin): the text is on screen to select */
    }
  }

  return (
    <DashCard as="section" aria-labelledby="partner-link-heading" className={cn("gap-4 p-5", className)}>
      <div className="flex flex-col gap-1">
        <DashCardHeader id="partner-link-heading" title={labels.title} />
        <p className="text-sm text-muted-foreground">{labels.body}</p>
      </div>

      {/* The link and the code as the product's own read-only fields — the
          staff profile's read-only email is the same dress. Selecting either
          selects all of it, for anyone copying by hand. */}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{labels.link}</span>
          <Input
            value={link}
            readOnly
            dir="ltr"
            onFocus={(event) => event.currentTarget.select()}
            className="numeric bg-muted font-medium"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{labels.code}</span>
          <Input
            value={code}
            readOnly
            dir="ltr"
            onFocus={(event) => event.currentTarget.select()}
            className="numeric bg-muted font-semibold tracking-widest sm:w-36"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => copy("link")}>
          {copied === "link" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied === "link" ? labels.copied : labels.copyLink}
        </Button>
        <Button type="button" variant="outline" onClick={() => copy("code")}>
          {copied === "code" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied === "code" ? labels.copied : labels.copyCode}
        </Button>
        <Button asChild variant="outline">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(labels.whatsappText)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircleIcon aria-hidden />
            {labels.whatsapp}
          </a>
        </Button>
      </div>
      <p className="mt-auto text-xs text-muted-foreground">{labels.window}</p>
      <span aria-live="polite" className="sr-only">
        {copied ? labels.copied : ""}
      </span>
    </DashCard>
  )
}
