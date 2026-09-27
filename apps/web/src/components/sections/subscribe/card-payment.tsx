"use client"

import * as React from "react"

import { useLocale, useTranslations } from "next-intl"

import { PayForm, RequestFields } from "@/components/sections/subscribe/pay-form"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { beginCharge, beginPayPal, chargeWithToken } from "@/lib/checkout/actions"
import { baisaToOmr, totalBaisa } from "@/lib/checkout/plan"
import type { CheckoutRequest } from "@/lib/checkout/schema"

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

/* The three wallet marks, drawn rather than imported: a brand icon set
   would be a dependency and a licence for three glyphs. Each is the
   official silhouette at a size that reads on a 12px button. */
const AppleMark = () => (
  <svg viewBox="0 0 24 24" className="size-5 fill-current" aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
)
const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
    <path fill="#4285F4" d="M23.06 12.25c0-.85-.08-1.67-.22-2.45H12v4.64h6.2a5.3 5.3 0 0 1-2.3 3.48v2.89h3.72c2.18-2 3.44-4.96 3.44-8.56z" />
    <path fill="#34A853" d="M12 23.5c3.11 0 5.72-1.03 7.62-2.79l-3.72-2.89c-1.03.69-2.35 1.1-3.9 1.1-3 0-5.54-2.03-6.45-4.75H1.71v2.98A11.5 11.5 0 0 0 12 23.5z" />
    <path fill="#FBBC05" d="M5.55 14.17a6.9 6.9 0 0 1 0-4.34V6.85H1.71a11.5 11.5 0 0 0 0 10.3l3.84-2.98z" />
    <path fill="#EA4335" d="M12 5.08c1.69 0 3.21.58 4.4 1.72l3.3-3.3C17.71 1.6 15.1.5 12 .5A11.5 11.5 0 0 0 1.71 6.85l3.84 2.98C6.46 7.11 9 5.08 12 5.08z" />
  </svg>
)
const SamsungMark = () => (
  <span className="text-[1.05rem] leading-none font-bold" aria-hidden="true">
    S
  </span>
)

/* PayPal's monogram, two-toned as PayPal draws it (the silhouette is the
   CC0 simple-icons path). The dark half turns white in the dark theme, the
   treatment PayPal's own guidelines give a dark background. */
const PayPalMark = () => (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
    <path
      className="fill-[#003087] dark:fill-white"
      d="M7.076 21.337H2.47a.641.641 0 0 1-.633-.74L4.944.901C5.026.382 5.474 0 5.998 0h7.46c2.57 0 4.578.543 5.69 1.81 1.01 1.15 1.304 2.42 1.012 4.287-.023.143-.047.288-.077.437-.983 5.05-4.349 6.797-8.647 6.797h-2.19c-.524 0-.968.382-1.05.9l-1.12 7.106z"
    />
    <path
      className="fill-[#009cde]"
      d="M21.222 6.917a3.35 3.35 0 0 0-.607-.541c-.013.076-.026.175-.041.254-.93 4.778-4.005 7.201-9.138 7.201h-2.19a.563.563 0 0 0-.556.479l-1.187 7.527h-.506l-.24 1.516a.56.56 0 0 0 .554.647h3.882c.46 0 .85-.334.922-.788.06-.26.76-4.852.816-5.09a.932.932 0 0 1 .923-.788h.58c3.76 0 6.705-1.528 7.565-5.946.36-1.847.174-3.388-.777-4.471z"
    />
  </svg>
)

const WALLETS = [
  { key: "apple", label: "walletApple", Mark: AppleMark },
  { key: "google", label: "walletGoogle", Mark: GoogleMark },
  { key: "samsung", label: "walletSamsung", Mark: SamsungMark },
] as const

/** PayPal's own tile: its own form, to its own action, the wallets' dress. */
function PayPalTile({ request, wide = false }: { request: CheckoutRequest; wide?: boolean }) {
  const t = useTranslations("subscribe.checkout.pay")
  return (
    <form action={beginPayPal} className={wide ? "block" : "contents"}>
      <RequestFields request={request} />
      <Button
        type="submit"
        variant="outline"
        className={wide ? "h-14 w-full gap-2 rounded-xl px-3" : "h-14 gap-1.5 rounded-xl px-2"}
        aria-label={t("walletPayPal")}
      >
        <PayPalMark />
        <span className="text-sm font-medium">PayPal</span>
      </Button>
    </form>
  )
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
export function CardPayment({
  request,
  paypal = null,
}: {
  request: CheckoutRequest
  /** PayPal's dollar figure at the peg, or null when PayPal is not configured. */
  paypal?: { usd: string } | null
}) {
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
            addons: { loader: true, displayPaymentBrands: false, saveCard: false },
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
        {paypal ? (
          <div className="mt-5">
            <PayPalTile request={request} wide />
            <p className="text-muted-foreground mt-2 text-center text-xs" dir="auto">
              {t("paypalUsd", { usd: paypal.usd })}
            </p>
          </div>
        ) : null}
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
    <>
      {/* THE WALLETS, first — the order a payment sheet is read in. They
          ride their own form to Tap's page, which is where Apple, Google
          and Samsung Pay are live on this account today; the card below
          is the one that never leaves. When Tap enables the wallet SDKs
          these buttons become native and this form retires. */}
      {/* One grid, two forms: the three wallets share Tap's hosted page and
          PayPal has its own door, so each form is `display: contents` and
          its buttons sit in the SAME row — two by two on a phone, four
          across from sm. */}
      <div className={paypal ? "grid grid-cols-2 gap-2 sm:grid-cols-4" : "grid grid-cols-3 gap-2"}>
        <form action={beginCharge} className="contents">
          <RequestFields request={request} />
          {WALLETS.map((wallet) => (
            <Button
              key={wallet.key}
              type="submit"
              variant="outline"
              className="h-14 gap-1.5 rounded-xl px-2"
              aria-label={t(wallet.label)}
            >
              <wallet.Mark />
              <span className="text-sm font-medium">{t("walletPay")}</span>
              <span className="sr-only">{t(wallet.label)}</span>
            </Button>
          ))}
        </form>
        {paypal ? <PayPalTile request={request} /> : null}
      </div>
      {paypal ? (
        <p className="text-muted-foreground mt-2 text-center text-xs" dir="auto">
          {t("paypalUsd", { usd: paypal.usd })}
        </p>
      ) : null}

      {/* the rule that divides the two ways to pay */}
      <div className="my-5 flex items-center gap-3" aria-hidden="true">
        <span className="bg-border h-px flex-1" />
        <span className="text-muted-foreground text-xs">
          {t("orCard")}
        </span>
        <span className="bg-border h-px flex-1" />
      </div>

    <form action={chargeWithToken} ref={formRef}>
      <RequestFields request={request} />
      <input ref={tokenRef} type="hidden" name="token" defaultValue="" />

      {/* the SDK paints its own iframe in here. The height is reserved only
          WHILE LOADING — enough that the pane does not jump as the fields
          arrive, and released the moment they do, so the button follows the
          card up instead of sitting below a chasm of reserved air. */}
      <div className="text-start">
        <span className="text-muted-foreground mb-2 block text-xs font-medium">
          {t("cardLabel")}
        </span>
        <div className="relative min-h-[5.25rem]">
          <div id={CARD_ELEMENT_ID} />
          {phase === "loading" ? (
            <p className="text-muted-foreground absolute inset-0 flex items-center justify-center text-xs">
              {t("cardLoading")}
            </p>
          ) : null}
        </div>
      </div>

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
      <p className="mt-4 text-center">
        <button
          type="button"
          onClick={() => setPhase("hosted")}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded-sm text-xs underline underline-offset-4 transition-colors focus-visible:ring-3 focus-visible:outline-none"
        >
          {t("hostedLink")}
        </button>
      </p>
    </form>
    </>
  )
}
