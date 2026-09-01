import { headers } from "next/headers"

import { dirFor, isLocale, type Locale } from "@/i18n/config"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { loadReceiptPdfData } from "@/lib/pdf/receipt-data"
import { allowShareRequest, clientKeyFromHeaders } from "@/lib/share/rate-limit"
import { loadPublicShareStrings, type PublicShareStrings } from "@/lib/share/public-strings"
import { resolveShareToken, type ShareLinkParams } from "@/lib/share/resolve"
import { loadSharedStatement } from "@/lib/share/statement"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The PUBLIC shared-document view (§8.15 point 3): a small branded page rather
 * than a file buried in a chat. NO LOGIN — the token in the URL is the whole
 * capability, and this route lives OUTSIDE (workspace)/(portals)/(auth), so it
 * inherits no session chrome, no nav and no org data beyond the one document's
 * own letterhead.
 *
 * It leaks NOTHING but that one document. The token is hashed server-side and
 * resolved under the service role to the ONE row it names (0023); the document
 * is then regenerated from that row's STORED params alone — a receipt by its
 * payment_id, a statement by its owner_id and period — never from anything on the
 * query string. There is no document identifier on the wire except the token, and
 * a token maps to exactly one row, so the view is provably incapable of reaching
 * another record. An expired, revoked or unknown token shows a clean notice, not
 * an error and not a leak.
 *
 * -- THE ONE SURFACE THAT KNOWS WHO IS READING --------------------------------
 * The office picks a language when it mints the link, and that is the best
 * guess anyone in the workspace can make. This page is where the guess meets
 * the person: ?lang= lets the reader say otherwise, in one tap, with no account
 * and no JavaScript — two plain links, because a public page held open on a
 * phone in a lift should need nothing but HTML.
 *
 * It changes what is RENDERED and nothing else. The token still resolves
 * exactly as it did — resolveShareToken() takes the path token and nothing
 * else, and ?lang= is USED only after that call has already returned (it is
 * read earlier, off the same searchParams the rate limiter needs, which is
 * why the ordering is worth stating precisely rather than loosely) — so the
 * value cannot reach another record,
 * cannot widen what this one resolves to, and cannot extend, revive or alter an
 * expiry (all of which live inside resolve_share_link, which never sees it).
 * The guard is isLocale, the same two-value allowlist every PDF route uses, so
 * a hostile value is not cleaned up, it is simply never used: the fallback
 * chain behind it is the one this page already had — the token's stored locale,
 * then the browser's, then English. Nothing here logs the URL, so the token
 * gains no new way to be written down.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// A shared bearer link must never be indexed.
//
// THE REFERRER POLICY IS PART OF THAT (hardening, not a fix): the token is
// IN the URL, so any request this page ever makes to a third party would
// carry the whole link in its Referer header. Today it makes none — the
// letterhead is server-fetched and inlined as a data: URI — so nothing
// leaks. This states the rule now, while that is still true, so the day
// someone adds an analytics tag, a web font or a remote logo here, the
// token does not quietly ride out with it.
export const metadata = {
  robots: { index: false, follow: false },
  referrer: "same-origin" as const,
}

type Params = {
  params: Promise<{ token: string }>
  /** Only ever read for `lang`. Nothing on this query string identifies a
   *  document — the token in the path is the whole capability. */
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** `requested` is typed `unknown` on purpose: it arrives as a string, as an
 *  array (?lang=en&lang=ar) or as undefined, and isLocale answers all three the
 *  same way — anything that is not exactly "en" or "ar" falls through to the
 *  chain this page has always used. */
const chooseLocale = (
  requested: unknown,
  stored: string | null,
  header: string | null
): Locale => {
  if (isLocale(requested)) return requested
  if (isLocale(stored)) return stored
  if (isLocale(header)) return header
  return "en"
}

/* It takes the LOCALE, not a direction: the two always agreed anyway, and one
   argument cannot be handed a direction that contradicts the words. */
const Notice = ({
  locale,
  title,
  body,
  poweredBy,
}: {
  locale: Locale
  title: string
  body: string
  poweredBy: string
}) => (
  <main
    lang={locale}
    dir={dirFor(locale)}
    className="mx-auto flex min-h-svh w-full max-w-md flex-col items-center justify-center gap-3 px-6 py-16 text-center"
  >
    <h1 className="text-lg font-semibold text-foreground">{title}</h1>
    <p className="text-sm text-muted-foreground">{body}</p>
    <p className="pt-8 text-xs text-muted-foreground/70">{poweredBy}</p>
  </main>
)

/** The office letterhead every shared document wears (§6): the logo when there
 *  is one, the office name as a wordmark when there is not. */
const Letterhead = ({
  logoDataUrl,
  name,
  primaryColor,
}: {
  logoDataUrl: string | null
  name: string
  primaryColor: string
}) =>
  logoDataUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoDataUrl} alt={name} className="h-10 w-auto max-w-[60%] object-contain" />
  ) : (
    <span className="text-lg font-semibold" style={{ color: primaryColor }}>
      {name}
    </span>
  )

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-2.5 last:border-b-0">
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className="numeric text-end text-sm font-medium text-foreground">{value}</span>
  </div>
)

/**
 * THE READER'S OWN SAY, in two links.
 *
 * A Segmented control would have been the workspace answer, but a Segmented
 * control is a client component and this page has no session, no chrome and no
 * reason to ship JavaScript to a tenant on a hotel wifi. Two anchors do the
 * whole job: each reloads THIS page in that language, which is what makes the
 * switch honest — the amount, the labels, the direction and the download link
 * all move together, so nobody taps the Arabic endonym and gets an English PDF.
 *
 * The chosen one is a <span>, not a link to itself, and wears the org's own
 * primary colour as its fill (the brand-colour law, spelled inline here because
 * this route lives outside the themed workspace and takes its colour from the
 * document letterhead, exactly as the amount tile does). Each label is an
 * ENDONYM carrying its own lang/dir, borrowed from pdfOptions so these are the
 * same two words the office chose between.
 */
const LanguageSwitch = ({
  token,
  locale,
  s,
  primaryColor,
  primaryForeground,
}: {
  token: string
  locale: Locale
  s: PublicShareStrings
  primaryColor: string
  primaryForeground: string
}) => (
  <div
    role="group"
    aria-label={s.language.label}
    className="inline-flex items-center gap-1 rounded-pill border border-border p-1"
  >
    {(["en", "ar"] as const).map((option) => {
      const label = option === "en" ? s.language.en : s.language.ar
      /* THE TOUCH TARGET IS THE WHOLE POINT HERE. 36px is the workspace's
         dense-row size, for a mouse on a table page; this control is read by
         one hand on a phone, and it is the ONLY way out of a language the
         reader cannot read. So it takes the same `pointer-coarse:h-11` bump
         every small button in ui/button carries — 44px the moment the pointer
         is a finger. */
      const shared =
        "inline-flex h-9 min-w-20 items-center justify-center rounded-pill px-4 text-sm font-medium pointer-coarse:h-11"
      return option === locale ? (
        <span
          key={option}
          lang={option}
          dir={dirFor(option)}
          aria-current="true"
          className={shared}
          style={{ backgroundColor: primaryColor, color: primaryForeground }}
        >
          {label}
        </span>
      ) : (
        /* The token stays in the PATH, where it already is; the only thing this
           link adds to the URL is the language. */
        <a
          key={option}
          href={`/s/${token}?lang=${option}`}
          hrefLang={option}
          lang={option}
          dir={dirFor(option)}
          rel="nofollow"
          className={`${shared} text-muted-foreground transition-colors hover:text-foreground`}
        >
          {label}
        </a>
      )
    })}
  </div>
)

const DownloadBar = ({
  token,
  locale,
  label,
  poweredBy,
  primaryColor,
  primaryForeground,
}: {
  token: string
  locale: Locale
  label: string
  poweredBy: string
  primaryColor: string
  primaryForeground: string
}) => (
  <div className="flex flex-col items-center gap-4 pt-6">
    {/* The file follows the page. Whatever language this page resolved to —
        the office's choice on the token, or the reader's own tap on the switch
        above — is the language the PDF is asked for, so the button can never
        hand over a document in a language the page is not written in. */}
    <a
      href={`/s/${token}/file?lang=${locale}`}
      hrefLang={locale}
      className="inline-flex h-11 w-full items-center justify-center rounded-lg px-5 text-sm font-medium transition-opacity hover:opacity-90"
      style={{ backgroundColor: primaryColor, color: primaryForeground }}
    >
      {label}
    </a>
    <p className="text-xs text-muted-foreground/70">{poweredBy}</p>
  </div>
)

const ReceiptView = async ({
  token,
  params,
  locale,
  dir,
  s,
}: {
  token: string
  params: ShareLinkParams
  locale: Locale
  dir: "ltr" | "rtl"
  s: PublicShareStrings
}) => {
  if (!params.paymentId) return null
  const admin = createAdminClient()
  // Regenerated from the STORED payment_id only, under the service role. RLS is
  // bypassed here, so the .eq(id)/.eq(org) filters inside the loader ARE the
  // boundary — and they are exactly the token's params, nothing from the URL.
  const loaded = await loadReceiptPdfData(admin, params.paymentId, params.orgId)
  if (!loaded) return null
  const { data, branding } = loaded
  const officeName = displayName(branding.nameEn, branding.nameAr, locale)
  const tenantName = data.tenant
    ? displayName(data.tenant.nameEn, data.tenant.nameAr, locale)
    : "–"
  const buildingName = data.unit
    ? displayName(data.unit.buildingNameEn, data.unit.buildingNameAr, locale)
    : null
  const unitLabel = data.unit
    ? [buildingName, data.unit.unitNumber].filter(Boolean).join(" · ")
    : "–"
  const method = s.receipt.methods[data.method] ?? data.method

  /* THE PAGE SAYS WHAT LANGUAGE IT IS IN, not only which way it runs. The root
     layout stamps <html lang> from the VIEWER's resolveLocale, and the viewer
     here is signed into nothing — so an Arabic receipt was announced to a
     screen reader as English prose and read out in an English voice. dir alone
     never fixed that; it only ever moved the pixels. Stated on the document
     root, where the switch above changes it in one hop. */
  return (
    <main
      lang={locale}
      dir={dir}
      className="mx-auto flex min-h-svh w-full max-w-md flex-col gap-6 px-5 py-8"
    >
      <header className="flex flex-col items-center gap-3 text-center">
        <Letterhead logoDataUrl={branding.logoDataUrl} name={officeName} primaryColor={branding.ink} />
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{s.receipt.title}</p>
        {/* High on the page, deliberately: a reader who cannot read this page
            must not have to scroll through it to find the way out. */}
        <LanguageSwitch
          token={token}
          locale={locale}
          s={s}
          primaryColor={branding.primaryColor}
          primaryForeground={branding.primaryForeground}
        />
      </header>

      <div
        className="flex flex-col items-center gap-1 rounded-xl px-5 py-6 text-center"
        style={{ backgroundColor: branding.primaryColor, color: branding.primaryForeground }}
      >
        <span className="text-xs opacity-90">{s.receipt.amount}</span>
        <span className="numeric text-2xl font-semibold">{formatMoney(data.amountBaisa, locale)}</span>
      </div>

      <section className="rounded-xl border border-border bg-card px-4 py-1">
        <Row label={s.receipt.receiptNo} value={data.receiptNumber} />
        <Row label={s.receipt.date} value={formatDate(data.receivedAt, locale)} />
        <Row label={s.receipt.method} value={method} />
        <Row label={s.receipt.tenant} value={tenantName} />
        <Row label={s.receipt.unit} value={unitLabel} />
        <Row label={s.receipt.contract} value={data.contractNumber} />
      </section>

      <DownloadBar
        token={token}
        locale={locale}
        label={s.download}
        poweredBy={s.poweredBy}
        primaryColor={branding.primaryColor}
        primaryForeground={branding.primaryForeground}
      />
    </main>
  )
}

const StatementView = async ({
  token,
  params,
  locale,
  dir,
  s,
}: {
  token: string
  params: ShareLinkParams
  locale: Locale
  dir: "ltr" | "rtl"
  s: PublicShareStrings
}) => {
  const loaded = await loadSharedStatement(token, params)
  if (!loaded) return null
  const { data, branding } = loaded
  const officeName = displayName(branding.nameEn, branding.nameAr, locale)
  const ownerName = displayName(data.ownerNameEn, data.ownerNameAr, locale)
  const scopeName =
    data.scope === "building"
      ? displayName(data.buildingNameEn, data.buildingNameAr, locale)
      : s.statement.combined
  const period = `${formatDate(data.periodStart, locale)} – ${formatDate(data.periodEnd, locale)}`

  /* THE PAGE SAYS WHAT LANGUAGE IT IS IN, not only which way it runs. The root
     layout stamps <html lang> from the VIEWER's resolveLocale, and the viewer
     here is signed into nothing — so an Arabic receipt was announced to a
     screen reader as English prose and read out in an English voice. dir alone
     never fixed that; it only ever moved the pixels. Stated on the document
     root, where the switch above changes it in one hop. */
  return (
    <main
      lang={locale}
      dir={dir}
      className="mx-auto flex min-h-svh w-full max-w-md flex-col gap-6 px-5 py-8"
    >
      <header className="flex flex-col items-center gap-3 text-center">
        <Letterhead logoDataUrl={branding.logoDataUrl} name={officeName} primaryColor={branding.ink} />
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{s.statement.title}</p>
        {/* Same placement as the receipt view, for the same reason. */}
        <LanguageSwitch
          token={token}
          locale={locale}
          s={s}
          primaryColor={branding.primaryColor}
          primaryForeground={branding.primaryForeground}
        />
      </header>

      <div className="flex flex-col gap-1 text-center">
        <p className="text-xs text-muted-foreground">{s.statement.preparedFor}</p>
        <p className="font-medium text-foreground">{ownerName}</p>
        <p className="numeric text-xs text-muted-foreground">{scopeName} · {period}</p>
      </div>

      <div
        className="flex flex-col items-center gap-1 rounded-xl px-5 py-6 text-center"
        style={{ backgroundColor: branding.primaryColor, color: branding.primaryForeground }}
      >
        <span className="text-xs opacity-90">{s.statement.net}</span>
        <span className="numeric text-2xl font-semibold">{formatMoney(data.totals.netBaisa, locale)}</span>
      </div>

      <section className="rounded-xl border border-border bg-card px-4 py-1">
        <Row label={s.statement.collected} value={formatMoney(data.totals.collectedBaisa, locale)} />
        <Row label={s.statement.ownerExpenses} value={formatMoney(data.totals.ownerExpensesBaisa, locale)} />
        <Row label={s.statement.managementFee} value={formatMoney(data.totals.managementFeeBaisa, locale)} />
        <Row label={s.statement.outstanding} value={formatMoney(data.totals.outstandingBaisa, locale)} />
      </section>

      <p className="text-center text-xs text-muted-foreground">{s.statement.note}</p>

      <DownloadBar
        token={token}
        locale={locale}
        label={s.download}
        poweredBy={s.poweredBy}
        primaryColor={branding.primaryColor}
        primaryForeground={branding.primaryForeground}
      />
    </main>
  )
}

const SharePage = async ({ params, searchParams }: Params) => {
  const { token } = await params
  const { lang: requestedLocale } = await searchParams
  const requestHeaders = await headers()
  const headerLocale = requestHeaders.get("accept-language")?.slice(0, 2) ?? null

  // Best-effort brake on the one no-login surface (§8.15). A blocked client sees
  // the same neutral notice, so the limiter reveals nothing about tokens either.
  // ...and it says so in the reader's own language. This notice was pinned to
  // English, which is the one thing a page whose whole purpose is "an Arabic
  // reader gets to choose" cannot do: someone who taps العربية, is brushed by
  // the limiter and lands on an English wall has been told nothing. There is no
  // token resolved here to borrow a language from, so it reads the same chain
  // the expired notice does — the reader's own ?lang=, then the browser's.
  if (!allowShareRequest(clientKeyFromHeaders(requestHeaders))) {
    const locale = chooseLocale(requestedLocale, null, headerLocale)
    const s = await loadPublicShareStrings(locale)
    return (
      <Notice
        locale={locale}
        title={s.busyTitle}
        body={s.busyBody}
        poweredBy={s.poweredBy}
      />
    )
  }

  const resolved = await resolveShareToken(token)

  // Unknown, expired or revoked: one clean notice, in the viewer's own language
  // since there is no document to borrow a language from.
  if (!resolved) {
    const locale = chooseLocale(requestedLocale, null, headerLocale)
    const s = await loadPublicShareStrings(locale)
    return (
      <Notice
        locale={locale}
        title={s.expiredTitle}
        body={s.expiredBody}
        poweredBy={s.poweredBy}
      />
    )
  }

  // The reader's own answer first, then the language the office minted onto
  // the token, then the browser's. Only ever which words get printed.
  const locale = chooseLocale(requestedLocale, resolved.locale, headerLocale)
  const dir = dirFor(locale)
  const s = await loadPublicShareStrings(locale)

  const view =
    resolved.kind === "receipt"
      ? await ReceiptView({ token, params: resolved, locale, dir, s })
      : await StatementView({ token, params: resolved, locale, dir, s })

  // A token that resolved but whose document could not be regenerated (a deleted
  // payment, an owner with nothing to state): the same neutral notice, never a
  // stack trace and never another record.
  if (!view) {
    return (
      <Notice
        locale={locale}
        title={s.expiredTitle}
        body={s.expiredBody}
        poweredBy={s.poweredBy}
      />
    )
  }

  return view
}

export default SharePage
