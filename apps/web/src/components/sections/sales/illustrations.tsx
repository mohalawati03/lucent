import { getTranslations } from "next-intl/server"
import { BathIcon, BedDoubleIcon, MessageCircleIcon, RulerIcon, SendIcon } from "lucide-react"

import { WhatsAppGlyph } from "@/components/chat/whatsapp"
import { PhoneFrame } from "@/components/shared/phone-frame"
import { formatBaisa } from "@/lib/checkout/plan"
import { cn } from "@/lib/utils"

/* The three pictures on /sales. They show features as the client's public
   site and the office's workspace present them, with illustrative names and
   figures; every word comes from the messages files, so each reads in the
   page's own language. */

/** A drawn building in place of a photograph (the spec rules out stock). */
function BuildingArt() {
  return (
    <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c8d9e6" />
          <stop offset="1" stopColor="#f5f1ea" />
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill="url(#sky)" />
      <circle cx="252" cy="44" r="16" fill="#fefdfb" opacity="0.9" />
      {/* the neighbour */}
      <rect x="28" y="92" width="74" height="88" rx="3" fill="#9fb4c4" />
      {/* the tower */}
      <rect x="112" y="34" width="104" height="146" rx="4" fill="#2f4156" />
      <rect x="112" y="34" width="104" height="10" rx="4" fill="#26364a" />
      {Array.from({ length: 9 }, (_, row) =>
        Array.from({ length: 4 }, (_, col) => (
          <rect
            key={`${row}-${col}`}
            x={124 + col * 22}
            y={52 + row * 13}
            width="14"
            height="7"
            rx="1.5"
            fill={(row * 4 + col) % 5 === 0 ? "#f3e2b8" : "#c8d9e6"}
            opacity={(row * 4 + col) % 5 === 0 ? 0.95 : 0.55}
          />
        ))
      )}
      {/* the low block */}
      <rect x="224" y="108" width="68" height="72" rx="3" fill="#7a8b99" />
      {Array.from({ length: 4 }, (_, row) =>
        Array.from({ length: 3 }, (_, col) => (
          <rect key={`b-${row}-${col}`} x={232 + col * 20} y={118 + row * 14} width="12" height="7" rx="1.5" fill="#e2ebf1" opacity="0.6" />
        ))
      )}
      <rect y="172" width="320" height="8" fill="#d8d2c7" />
    </svg>
  )
}

/** A listing on the office's public website, on a phone — in the office's name. */
export async function ListingPhone() {
  const t = await getTranslations("sales.listing")

  return (
    <PhoneFrame>
      <div aria-hidden="true" className="pt-10 pb-5">
        <div className="flex items-center gap-2 px-4 pb-3">
          <span className="flex size-7 items-center justify-center rounded-full bg-[#2f4156] text-[0.7rem] font-semibold text-white">
            {t("office").slice(0, 1)}
          </span>
          <span className="text-sm font-medium">{t("office")}</span>
        </div>
        <div className="relative aspect-[16/10] w-full">
          <BuildingArt />
          <span className="absolute start-3 top-3 rounded-full bg-[#5f8471] px-2.5 py-0.5 text-[0.65rem] font-medium text-white">
            {t("badge")}
          </span>
        </div>
        <div className="px-4 pt-4">
          <p className="text-[0.95rem] leading-snug font-medium">{t("title")}</p>
          <p className="mt-1 text-lg font-semibold text-[#2f4156]">{t("price")}</p>
          <p className="mt-2 flex items-center gap-3 text-[0.7rem] text-[#5f7d96]">
            <BedDoubleIcon className="size-3.5" />
            <BathIcon className="size-3.5" />
            <RulerIcon className="size-3.5" />
            <span>{t("specs")}</span>
          </p>
          <div className="mt-4 rounded-2xl bg-white/80 p-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-full bg-[#e2ebf1] text-sm font-medium text-[#2f4156]">
                {t("agent").slice(0, 1)}
              </span>
              <span className="flex flex-col">
                <span className="text-[0.8rem] font-medium">{t("agent")}</span>
                <span className="text-[0.65rem] text-[#5f7d96]">{t("role")}</span>
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <span className="flex items-center justify-center gap-1.5 rounded-full bg-[#1c2229] py-2 text-[0.7rem] font-medium text-white">
                <WhatsAppGlyph className="size-3.5" />
                {t("whatsapp")}
              </span>
              <span className="flex items-center justify-center gap-1.5 rounded-full bg-[#e2ebf1] py-2 text-[0.7rem] font-medium text-[#1c2229]">
                <MessageCircleIcon className="size-3.5" />
                {t("ask")}
              </span>
            </div>
          </div>
        </div>
      </div>
    </PhoneFrame>
  )
}

/** "Four customers match this property", and the one tap that sends it. */
export async function MatchCard() {
  const t = await getTranslations("sales.match")
  const customers = ["c1", "c2", "c3", "c4"] as const

  return (
    <div className="glass mx-auto w-full max-w-md rounded-3xl p-6" role="img" aria-label={t("title")}>
      <div aria-hidden="true">
        <p className="text-base font-medium">{t("title")}</p>
        <p className="text-muted-foreground mt-1 text-xs">{t("property")}</p>
        <ul className="mt-4 space-y-2">
          {customers.map((key) => (
            <li key={key} className="bg-muted/50 flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm">
              <span className="flex items-center gap-2.5">
                <span className="bg-ice-veil text-foreground/80 flex size-7 items-center justify-center rounded-full text-xs font-medium">
                  {t(key).slice(0, 1)}
                </span>
                <span>{t(key)}</span>
              </span>
              <span className="text-muted-foreground text-xs">{t(`${key}meta`)}</span>
            </li>
          ))}
        </ul>
        <span className="bg-foreground text-background mt-4 flex items-center justify-center gap-2 rounded-full py-2.5 text-sm font-medium">
          <SendIcon className="size-4 rtl:-scale-x-100" />
          {t("send")}
        </span>
      </div>
    </div>
  )
}

/** The month's commissions: who listed, who closed, and what is collected. */
export async function CommissionCard() {
  const t = await getTranslations("sales.commission")
  const deals = [
    { key: "d1", baisa: 1_440_000, collected: true },
    { key: "d2", baisa: 2_600_000, collected: false },
    { key: "d3", baisa: 480_000, collected: true },
  ] as const

  return (
    <div className="glass mx-auto w-full max-w-md rounded-3xl p-6" role="img" aria-label={t("title")}>
      <div aria-hidden="true">
        <p className="text-base font-medium">{t("title")}</p>
        <ul className="mt-4 space-y-3">
          {deals.map((deal) => (
            <li key={deal.key} className="border-border/60 border-b pb-3 last:border-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium">{t(deal.key)}</span>
                <span dir="ltr" className="text-sm font-medium">
                  {formatBaisa(deal.baisa)}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="text-muted-foreground text-xs">{t(`${deal.key}split`)}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[0.65rem] font-medium",
                    deal.collected ? "bg-sage/15 text-sage" : "bg-amber/15 text-[#7d6431] dark:text-amber"
                  )}
                >
                  {deal.collected ? t("collected") : t("pending")}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground mt-4 text-xs">{t("currency")}</p>
      </div>
    </div>
  )
}
