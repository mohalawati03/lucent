"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

/**
 * Shows a freshly minted invitation link with a copy button (§8.12). The link
 * is a bearer credential (it carries the raw token, which exists in readable
 * form only here), so it is shown once, plainly, and not stored — and the
 * caption warns that anyone holding it can accept the invitation.
 */
export const ShareLink = ({ link }: { link: string }) => {
  const t = useTranslations("property.settings.team")
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked (insecure context, permission): the field is
      // selectable, so the link is still copyable by hand.
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Input
          readOnly
          dir="ltr"
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="font-mono text-xs"
        />
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("linkNote")}</p>
    </div>
  )
}
