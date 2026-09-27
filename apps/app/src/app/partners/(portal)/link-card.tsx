"use client"

import { useState } from "react"
import { CheckIcon, CopyIcon, MessageCircleIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * The partner's link and code, with the three things a partner does with
 * them: copy the link, copy the code, send it on WhatsApp (where most of
 * these introductions actually happen).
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
    code: string
    copyLink: string
    copyCode: string
    copied: string
    whatsapp: string
    whatsappText: string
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
    <section className={cn("flex flex-col gap-4 rounded-card bg-card p-5", className)}>
      <div className="flex flex-col gap-1">
        <h2 className="heading text-base">{labels.title}</h2>
        <p className="text-sm text-muted-foreground">{labels.body}</p>
      </div>

      <div className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="numeric truncate font-medium select-all" dir="ltr">
          {link}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
          {labels.code}
          <span className="numeric rounded-md bg-card px-2 py-0.5 font-semibold tracking-widest text-foreground select-all" dir="ltr">
            {code}
          </span>
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={() => copy("link")}>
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
      <span aria-live="polite" className="sr-only">
        {copied ? labels.copied : ""}
      </span>
    </section>
  )
}
