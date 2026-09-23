"use client"

import * as React from "react"

import { useLocale, useTranslations } from "next-intl"

import { PayForm, RequestFields } from "@/components/sections/subscribe/pay-form"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { chargeWithToken } from "@/lib/checkout/actions"
import { baisaToOmr, totalBaisa } from "@/lib/checkout/plan"
import type { CheckoutRequest } from "@/lib/checkout/schema"
import { cn } from "@/lib/utils"

/**
 * The slice of Tap's Card SDK this component speaks to. There is no npm
 * package — the SDK arrives as a global from Tap's CDN — so the shape is
 * declared here, narrowly and defensively: every enum is optional and every
 * read carries a plain-string fallback, because a CDN that ships a renamed
 * constant must not be able to take the checkout down with it.
 */
interface TapCardSdk {
  renderTapCard: (
    elementId: string,
    config: Record<string, unknown>
  ) => { unmount?: () => void } | undefined
  tokenize: () => void
  Theme?: Record<string, string>
  Currencies?: Record<string, string>
  Direction?: Record<string, string>
  Edges?: Record<string, string>
  Locale?: Record<string, string>
}

/** What onSuccess hands back: the tok_xxx, flat or wrapped. */
interface TapTokenResult {
  id?: string
  token?: { id?: string }
}

declare global {
  interface Window {
    CardSDK?: TapCardSdk
  }
}

const SDK_SRC = "https://tap-sdks.b-cdn.net/card/1.0.2/index.js"

/* Past this, the card form is declared a no-show and the hosted page takes
   over. It covers both failures that look identical to a waiting customer:
   a script that never arrives, and one that arrives but never calls
   onReady. The last step of the funnel is never left sitting and spinning. */
const SDK_TIMEOUT_MS = 12000

const CARD_ELEMENT_ID = "lucent-tap-card"

/* One load per page life, shared by every mount (React's dev double-effect
   included). A rejection clears the latch so a later attempt may retry. */
let sdkLoad: Promise<TapCardSdk> | null = null

function loadCardSdk(): Promise<TapCardSdk> {
  if (window.CardSDK) return Promise.resolve(window.CardSDK)
  if (sdkLoad) return sdkLoad

  const pending = new Promise<TapCardSdk>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = SDK_SRC
    script.async = true
    script.addEventListener("load", () => {
      if (window.CardSDK) resolve(window.CardSDK)
      else reject(new Error("Tap card SDK loaded without CardSDK"))
    })
    script.addEventListener("error", () =>
      reject(new Error("Tap card SDK script failed to load"))
    )
    document.head.appendChild(script)
    window.setTimeout(() => reject(new Error("Tap card SDK timed out")), SDK_TIMEOUT_MS)
  })
  sdkLoad = pending
  pending.catch(() => {
    if (sdkLoad === pending) sdkLoad = null
  })
  return pending
}

type Phase = "loading" | "ready" | "tokenizing" | "submitting" | "hosted"

/**
 * The payment step's card, entered HERE. Tap's Card SDK paints its own
 * PCI-scoped fields into an iframe inside our card and tokenises what the
 * visitor typed; the tok_xxx — never a card number — rides our own hidden
 * form to chargeWithToken.
 *
 * The button is OURS (the luminous CTA every other step ends on), not the
 * SDK's: it calls tokenize(), and onSuccess writes the token into the
 * hidden input and submits. Everything else about the request travels in
 * the same hidden fields the hosted form carries, and is re-validated and
 * re-priced server-side either way.
 *
 * NEVER A DEAD END. A missing public key, a CDN that will not answer, an
 * SDK that renders nothing, a visitor the embedded card simply will not
 * serve — each one falls back to PayForm and Tap's hosted page rather than
 * stranding somebody at the last step of the funnel with money in hand.
 */
export function CardPayment({ request }: { request: CheckoutRequest }) {
  const t = useTranslations("subscribe.checkout.pay")
  const locale = useLocale()
  /* The SDK paints its own iframe and cannot read our palette, so the theme
     is handed to it explicitly — a light card slab inside the night pane is
     a white hole in the page, measured in a browser before this line
     existed. Only ever read inside the effect, so the server's "light"
     first render can never mismatch the client's. */
  const { resolvedTheme } = useTheme()

  /* Read as full member expressions, never destructured off process.env —
     that is the form the bundler inlines into the browser bundle. */
  const publicKey = process.env.NEXT_PUBLIC_TAP_PUBLIC_KEY
  const merchantId = process.env.NEXT_PUBLIC_TAP_MERCHANT_ID

  const formRef = React.useRef<HTMLFormElement>(null)
  const tokenRef = React.useRef<HTMLInputElement>(null)

  const [phase, setPhase] = React.useState<Phase>(
    publicKey && merchantId ? "loading" : "hosted"
  )
  const [cardFailed, setCardFailed] = React.useState(false)

  /* The same figure the order summary prints, from the same integer baisa —
     Tap wants it as a decimal number in the transaction currency. The
     server re-derives the real amount from the plan and the unit count
     regardless: this copy is what the SDK shows, never what is charged. */
  const amount = Number(baisaToOmr(totalBaisa(request.plan, request.units)))
  const arabic = locale === "ar"

  React.useEffect(() => {
    if (!publicKey || !merchantId) return

    let cancelled = false
    let unmount: (() => void) | undefined

    /* One watchdog for every silent failure downstream of a script that
       did load — it can only ever fire while the card is still loading. */
    const watchdog = window.setTimeout(() => {
      if (!cancelled) {
        setPhase((current) => (current === "loading" ? "hosted" : current))
      }
    }, SDK_TIMEOUT_MS)

    loadCardSdk().then(
      (sdk) => {
        if (cancelled) return
        try {
          const rendered = sdk.renderTapCard(CARD_ELEMENT_ID, {
            publicKey,
            merchant: { id: merchantId },
            transaction: { amount, currency: sdk.Currencies?.OMR ?? "OMR" },
            acceptance: { supportedCards: "ALL" },
            fields: { cardHolder: true },
            /* NOT interface.loader/displayPaymentBrands, whatever the docs
               say: 1.0.2 reads them off `addons` and throws "Cannot read
               properties of undefined (reading 'loader')" from inside its
               own render when the object is missing — asynchronously, past
               any try/catch of ours. Verified in a browser, not assumed. */
            addons: { loader: true, displayPaymentBrands: true, saveCard: false },
            interface: {
              theme:
                resolvedTheme === "dark"
                  ? (sdk.Theme?.DARK ?? "dark")
                  : (sdk.Theme?.LIGHT ?? "light"),
              edges: sdk.Edges?.CURVED ?? "curved",
              direction: arabic
                ? (sdk.Direction?.RTL ?? "rtl")
                : (sdk.Direction?.LTR ?? "ltr"),
              locale: arabic ? (sdk.Locale?.AR ?? "ar") : (sdk.Locale?.EN ?? "en"),
            },
            onReady: () => {
              if (!cancelled) setPhase("ready")
            },
            onSuccess: (data: TapTokenResult) => {
              if (cancelled) return
              const id = data?.id ?? data?.token?.id
              if (!id || !tokenRef.current || !formRef.current) {
                console.error("[checkout] tokenize returned no token id")
                setCardFailed(true)
                setPhase("ready")
                return
              }
              /* uncontrolled on purpose: the token is written once, read
                 once by the FormData the action receives, never rendered */
              tokenRef.current.value = id
              setPhase("submitting")
              formRef.current.requestSubmit()
            },
            onError: (caught: unknown) => {
              console.error("[checkout] card SDK error:", caught)
              if (cancelled) return
              setCardFailed(true)
              setPhase("ready")
            },
          })
          unmount = rendered?.unmount
        } catch (caught) {
          console.error("[checkout] renderTapCard threw:", caught)
          if (!cancelled) setPhase("hosted")
        }
      },
      (caught) => {
        console.error("[checkout] Tap card SDK unavailable:", caught)
        if (!cancelled) setPhase("hosted")
      }
    )

    return () => {
      cancelled = true
      window.clearTimeout(watchdog)
      try {
        unmount?.()
      } catch {
        /* the SDK took its own iframe with it — nothing left to tear down */
      }
    }
    /* A theme flip re-runs this: the cleanup unmounts the old card and a
       new one is painted in the new palette. Half-typed digits are lost,
       which is the right trade — the visitor just changed the lights. */
  }, [publicKey, merchantId, amount, arabic, resolvedTheme])

  if (phase === "hosted") {
    /* One line to correct the record: the body copy above this card says
       the card is entered here, and on this path it is not. Quiet, and
       true whether the SDK failed or the visitor asked for Tap's page. */
    return (
      <>
        <p className="text-muted-foreground mb-5 text-center text-xs leading-relaxed">
          {t("hostedNote")}
        </p>
        <PayForm request={request} />
      </>
    )
  }

  const busy = phase === "tokenizing" || phase === "submitting"

  const pay = () => {
    const sdk = window.CardSDK
    if (!sdk) {
      setPhase("hosted")
      return
    }
    setCardFailed(false)
    setPhase("tokenizing")
    try {
      sdk.tokenize()
    } catch (caught) {
      console.error("[checkout] tokenize threw:", caught)
      setCardFailed(true)
      setPhase("ready")
    }
  }

  return (
    <form action={chargeWithToken} ref={formRef}>
      <RequestFields request={request} />
      <input ref={tokenRef} type="hidden" name="token" defaultValue="" />

      <p className="text-eyebrow text-muted-foreground text-center">{t("cardTitle")}</p>
      {/* the SDK paints its own iframe in here. The height is reserved only
          WHILE LOADING — enough that the pane does not jump as the fields
          arrive, and released the moment they do, so the button follows the
          card up instead of sitting below a chasm of reserved air. */}
      <div
        id={CARD_ELEMENT_ID}
        className={cn("mt-3 text-start", phase === "loading" && "min-h-40")}
      />

      {phase === "loading" ? (
        <p className="text-muted-foreground text-center text-xs leading-relaxed">
          {t("cardLoading")}
        </p>
      ) : null}

      {cardFailed ? (
        <p role="alert" className="text-destructive mt-2 text-sm leading-relaxed">
          {t("cardError")}
        </p>
      ) : null}

      <Button
        type="button"
        onClick={pay}
        variant="luminous"
        size="xl"
        className="mt-6 w-full"
        disabled={phase !== "ready"}
        aria-busy={busy}
      >
        {busy ? t("cardProcessing") : t("payNow")}
      </Button>

      {/* the reassurance rides under the button, as it does on the hosted
          form — and under that, the quiet door back to Tap's own page for
          anyone this card will not serve */}
      <p className="text-muted-foreground mt-4 text-center text-xs leading-relaxed">
        {t("secure")}
      </p>
      <p className="mt-3 text-center">
        <button
          type="button"
          onClick={() => setPhase("hosted")}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded-sm text-xs underline underline-offset-4 transition-colors focus-visible:ring-3 focus-visible:outline-none"
        >
          {t("hostedLink")}
        </button>
      </p>
    </form>
  )
}
