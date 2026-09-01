"use client"

import { useState, useTransition } from "react"
import { useLocale, useTranslations } from "next-intl"
import { CheckIcon, CopyIcon, MessageCircleIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatDate } from "@/lib/format"
import type { Locale } from "@/i18n/config"

/**
 * A freshly minted share link (§8.15 point 3), shown once for the office or the
 * landlord to send by hand. The token exists in readable form only inside this
 * URL and only until the surface is left, so it is shown plainly, never stored,
 * and the office is told plainly that the send is theirs to make (nothing is
 * sent automatically). A copy button and a WhatsApp deep link — "share by WhatsApp, not
 * an email attachment" — plus the expiry and a revoke control, the right answer
 * to a link that may have leaked.
 */
export const ShareResult = ({
  url,
  expiresAt,
  onRevoke,
}: {
  url: string
  expiresAt: string
  onRevoke: () => Promise<{ ok: boolean }>
}) => {
  const t = useTranslations("share")
  const locale = useLocale() as Locale
  const [copied, setCopied] = useState(false)
  const [revoked, setRevoked] = useState(false)
  const [busy, start] = useTransition()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked (insecure context): the field is selectable, so the
      // link is still copyable by hand.
    }
  }

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${t("whatsappPrefix")} ${url}`)}`

  const revoke = () =>
    start(async () => {
      const result = await onRevoke()
      if (!result.ok) {
        toast.error(t("errors.server"))
        return
      }
      setRevoked(true)
      toast.success(t("revoked"))
    })

  if (revoked) {
    return (
      <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        {t("revokedNote")}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-md border border-cleared-surface bg-cleared-surface/40 p-3">
      <div className="flex items-center gap-2">
        <Input
          readOnly
          dir="ltr"
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="font-mono text-xs"
        />
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm">
          <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
            <MessageCircleIcon aria-hidden />
            {t("whatsapp")}
          </a>
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={revoke} disabled={busy}>
          {busy ? t("revoking") : t("revoke")}
        </Button>
      </div>

      <p className="numeric text-xs text-muted-foreground">
        {t("expires", { date: formatDate(expiresAt, locale) })}
      </p>
      <p className="text-xs text-muted-foreground">{t("note")}</p>
    </div>
  )
}
