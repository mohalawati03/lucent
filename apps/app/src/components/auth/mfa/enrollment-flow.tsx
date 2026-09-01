"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { CheckIcon, CopyIcon, DownloadIcon, ShieldCheckIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import {
  activateTotpFactor,
  beginTotpEnrollment,
  consumeRecoveryCodeAction,
  mintRecoveryCodesAction,
  removeTotpFactor,
  stepUpWithCode,
} from "@/components/auth/mfa/actions"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export type FactorSummary = {
  id: string
  friendlyName: string | null
  status: "verified" | "unverified"
  createdAt: string
}

type Enrollment = { factorId: string; qrCodeSvg: string; secret: string }

type Props = {
  factors: FactorSummary[]
  /** aal2 iff this session has already cleared a second factor. */
  steppedUp: boolean
  /** true iff a verified factor exists (nextLevel could reach aal2). */
  hasVerified: boolean
  /** Admin block hosts this to let an admin reach aal2; workspace shows the tab. */
  variant: "workspace" | "admin"
  /** Owner routed here because a sensitive surface demanded 2FA. */
  enrolRequired?: boolean
  /** The translated name of the settings tab the gate is protecting (from the
   *  ?next= the sensitive surface passed), so the explainer can say where the
   *  owner continues to after setup — which also answers "why is the Security
   *  tab underlined when I clicked Branding?". */
  gateTarget?: string
  /** Arrived from the login-time recovery branch (one code already spent). The
   *  lost authenticator's factor is still verified, so skip the challenge card
   *  and go straight to enrolling a fresh factor — otherwise the user would be
   *  asked for a second code and could dead-end on their last one. */
  postRecovery?: boolean
  /** Where to land after a successful admin step-up / enrol. Default: refresh. */
  returnTo?: string
}

type Phase = "manage" | "challenge" | "enrolling" | "recovery"

const CODE_RE = /^[0-9]{6}$/

/**
 * The one 2FA surface, driven by which of three states the caller is in:
 *   - no factor            → enrol (QR + secret → verify a code → save recovery codes)
 *   - factor, session aal1 → challenge (enter a code to step up, or recover)
 *   - factor, session aal2 → manage (list factors, remove one, regenerate codes)
 *
 * Rendered on the workspace security tab AND inside the admin two-factor block,
 * so both a platform admin and an org owner reach aal2 through the same code.
 * Every mutating call is a server action (cookie persistence); no secret, code
 * or QR payload is ever logged. RTL rides on the document dir; only the code and
 * secret fields are pinned dir="ltr" because a TOTP code is Latin whatever the
 * interface language is.
 *
 * ── what this pass changed, and what it did not ─────────────────────────────
 *
 * Not one call, guard or phase transition. It is the LOOK: it keeps `ui/card`
 * rather than the record page's porcelain plane, because it sits in the
 * settings shell beside six other tabs that all still draw that card, and one
 * tab in a different material is worse than seven in a plain one.
 *
 * Inside it, three things were wrong rather than merely plain. The "Active"
 * chip was painted `bg-paid-surface`/`text-paid`, two tokens that DO NOT EXIST
 * in globals.css — the chip rendered as unstyled text on the card, and a
 * healthy factor is exactly the state the design says must be colourless
 * anyway, so it is now a quiet outlined chip with a check glyph. The recovery
 * codes were a bare list nobody could count; they are numbered and tabular now.
 * And every action button spun its own "working" label with no affordance,
 * where <Button loading> already exists and keeps the label.
 */
export function EnrollmentFlow({
  factors,
  steppedUp,
  hasVerified,
  variant,
  enrolRequired,
  gateTarget,
  postRecovery,
  returnTo,
}: Props) {
  const t = useTranslations("twoFactor")
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  // A just-recovered session (aal1, but a code already proved identity) enrols a
  // fresh factor rather than being challenged again — see the postRecovery prop.
  const initialPhase: Phase = !hasVerified
    ? "manage"
    : steppedUp
      ? "manage"
      : postRecovery
        ? "manage"
        : "challenge"
  const [phase, setPhase] = useState<Phase>(initialPhase)
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showRecoveryInput, setShowRecoveryInput] = useState(false)
  const [recoveryInput, setRecoveryInput] = useState("")

  const verifiedFactors = factors.filter((f) => f.status === "verified")

  const clearMessages = () => {
    setError(null)
    setNotice(null)
  }

  // ── begin a fresh enrolment (from the intro, or after a recovery-code reset) ──
  const begin = () =>
    startTransition(async () => {
      clearMessages()
      const res = await beginTotpEnrollment()
      if (!res.ok) {
        setError(t("errors.enrollFailed"))
        return
      }
      setEnrollment({
        factorId: res.data.factorId,
        qrCodeSvg: res.data.qrCodeSvg,
        secret: res.data.secret,
      })
      setCode("")
      setPhase("enrolling")
    })

  // ── verify the first code → factor becomes verified AND session becomes aal2 ──
  const activate = () =>
    startTransition(async () => {
      clearMessages()
      if (!enrollment) return
      if (!CODE_RE.test(code)) {
        setError(t("errors.codeFormat"))
        return
      }
      const res = await activateTotpFactor(enrollment.factorId, code)
      if (!res.ok) {
        setError(t("errors.codeInvalid"))
        return
      }
      // Freshly at aal2 — mint the recovery codes now, while stepped up.
      const mint = await mintRecoveryCodesAction()
      setRecoveryCodes(mint.ok ? mint.data : [])
      setPhase("recovery")
    })

  // ── step this session up against an already-verified factor ──────────────────
  const challenge = () =>
    startTransition(async () => {
      clearMessages()
      if (!CODE_RE.test(code)) {
        setError(t("errors.codeFormat"))
        return
      }
      const res = await stepUpWithCode(code)
      if (!res.ok) {
        setError(t("errors.codeInvalid"))
        return
      }
      finish()
    })

  // ── recover with a single-use code: proves identity, then re-enrol a factor ──
  // A consumed recovery code cannot itself mint an aal2 token (only mfa.verify
  // does), so the honest path is: confirm the code, then enrol a NEW factor —
  // verifying that new factor is what raises the session to aal2.
  const recover = () =>
    startTransition(async () => {
      clearMessages()
      const res = await consumeRecoveryCodeAction(recoveryInput)
      if (!res.ok || !res.data) {
        setError(t("errors.recoveryInvalid"))
        return
      }
      setShowRecoveryInput(false)
      setRecoveryInput("")
      // Straight into a fresh enrolment; the new factor replaces the lost one.
      begin()
    })

  const regenerate = () =>
    startTransition(async () => {
      clearMessages()
      const res = await mintRecoveryCodesAction()
      if (!res.ok) {
        setError(t("errors.recoveryFailed"))
        return
      }
      setRecoveryCodes(res.data)
      setPhase("recovery")
    })

  const remove = (factorId: string) =>
    startTransition(async () => {
      clearMessages()
      const res = await removeTotpFactor(factorId)
      if (!res.ok) {
        setError(t("errors.removeFailed"))
        return
      }
      router.refresh()
    })

  // Where a successful step-up / enrol lands the caller.
  const finish = () => {
    if (returnTo) {
      router.push(returnTo)
      return
    }
    router.refresh()
  }

  const copy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(
      () => setNotice(t("copied")),
      () => setError(t("errors.copyFailed"))
    )
  }

  const downloadRecovery = () => {
    const blob = new Blob([recoveryCodes.join("\n") + "\n"], { type: "text/plain" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "lucent-recovery-codes.txt"
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-6">
      {/* The gate explainer (§16): an owner sent here by a sensitive surface
          deserves a sell, not a scold — why the extra step exists, that it
          takes a minute with any authenticator app, and exactly where they
          continue to once it is on. Brand-tinted, never alarm-red: nothing is
          wrong, something good is one minute away. */}
      {enrolRequired && phase !== "recovery" && (
        <section
          role="status"
          className="flex gap-3.5 rounded-lg bg-accent px-4 py-3.5"
        >
          <span
            aria-hidden
            className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-wash text-brand-ink"
          >
            <ShieldCheckIcon className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="text-sm font-medium">{t("gateTitle")}</h3>
            <p className="text-sm text-muted-foreground">{t("gateWhy")}</p>
            <p className="text-sm text-muted-foreground">{t("gateHow")}</p>
            <p className="text-sm font-medium text-brand-ink">
              {gateTarget ? t("gateReturn", { target: gateTarget }) : t("gateReturnGeneric")}
            </p>
          </div>
        </section>
      )}

      {phase === "manage" && (!hasVerified || (postRecovery && !steppedUp)) && (
        <IntroCard t={t} pending={pending} onBegin={begin} />
      )}

      {phase === "manage" && hasVerified && steppedUp && (
        <ManageCard
          t={t}
          factors={verifiedFactors}
          pending={pending}
          onRemove={remove}
          onRegenerate={regenerate}
        />
      )}

      {phase === "challenge" && (
        <ChallengeCard
          t={t}
          code={code}
          setCode={setCode}
          onSubmit={challenge}
          pending={pending}
          showRecoveryInput={showRecoveryInput}
          setShowRecoveryInput={setShowRecoveryInput}
          recoveryInput={recoveryInput}
          setRecoveryInput={setRecoveryInput}
          onRecover={recover}
        />
      )}

      {phase === "enrolling" && enrollment && (
        <EnrollCard
          t={t}
          enrollment={enrollment}
          code={code}
          setCode={setCode}
          onActivate={activate}
          onCopySecret={() => copy(enrollment.secret)}
          pending={pending}
        />
      )}

      {phase === "recovery" && (
        <RecoveryCard
          t={t}
          codes={recoveryCodes}
          onCopy={() => copy(recoveryCodes.join("\n"))}
          onDownload={downloadRecovery}
          onDone={variant === "admin" ? finish : () => router.refresh()}
          doneLabel={variant === "admin" ? t("continueToAdmin") : t("done")}
        />
      )}

      <p aria-live="polite" className="min-h-5 text-sm">
        {error && <span className="text-destructive-ink">{error}</span>}
        {notice && <span className="text-muted-foreground">{notice}</span>}
      </p>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────

type T = (key: string) => string

function IntroCard({ t, pending, onBegin }: { t: T; pending: boolean; onBegin: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("setupTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm text-muted-foreground">{t("setupIntro")}</p>
        <Button onClick={onBegin} loading={pending}>
          {pending ? t("working") : t("beginSetup")}
        </Button>
      </CardContent>
    </Card>
  )
}

function EnrollCard({
  t,
  enrollment,
  code,
  setCode,
  onActivate,
  onCopySecret,
  pending,
}: {
  t: T
  enrollment: Enrollment
  code: string
  setCode: (v: string) => void
  onActivate: () => void
  onCopySecret: () => void
  pending: boolean
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("scanTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{t("scanIntro")}</p>

        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          {/* Supabase returns the QR as a `data:image/svg+xml;utf-8,<svg…>`
              URI — no network fetch, nothing external. It is an IMAGE source,
              not a fragment: injected as innerHTML the `data:…,` prefix paints
              as literal text above the code, so it rides an <img> instead. On a
              fixed WHITE plate whichever palette the reader is in, because a
              phone camera reading an inverted QR is a coin toss. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- the source is
              an inline data: URI (zero bytes over the wire); next/image cannot
              optimise or proxy a data URI, so a plain <img> is exactly right. */}
          <img
            className="size-44 shrink-0 self-center rounded-xl bg-white p-3 shadow-xs sm:self-start"
            src={enrollment.qrCodeSvg}
            alt={t("qrAlt")}
          />
          <div className="flex w-full min-w-0 flex-col gap-1.5">
            <Label htmlFor="mfa-secret">{t("secretLabel")}</Label>
            <p className="text-2xs text-tertiary-foreground">{t("secretHint")}</p>
            <div className="flex items-center gap-2">
              <Input
                id="mfa-secret"
                readOnly
                value={enrollment.secret}
                dir="ltr"
                className="font-mono tracking-wider"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button type="button" variant="outline" onClick={onCopySecret}>
                <CopyIcon aria-hidden />
                {t("copy")}
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="mfa-code">{t("codeLabel")}</Label>
          <CodeInput value={code} onChange={setCode} onEnter={onActivate} />
        </div>

        <div>
          <Button onClick={onActivate} loading={pending} disabled={!CODE_RE.test(code)}>
            {pending ? t("working") : t("activate")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ChallengeCard({
  t,
  code,
  setCode,
  onSubmit,
  pending,
  showRecoveryInput,
  setShowRecoveryInput,
  recoveryInput,
  setRecoveryInput,
  onRecover,
}: {
  t: T
  code: string
  setCode: (v: string) => void
  onSubmit: () => void
  pending: boolean
  showRecoveryInput: boolean
  setShowRecoveryInput: (v: boolean) => void
  recoveryInput: string
  setRecoveryInput: (v: string) => void
  onRecover: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("challengeTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("challengeIntro")}</p>

        {!showRecoveryInput ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mfa-code">{t("codeLabel")}</Label>
              <CodeInput value={code} onChange={setCode} onEnter={onSubmit} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={onSubmit} loading={pending} disabled={!CODE_RE.test(code)}>
                {pending ? t("working") : t("verify")}
              </Button>
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() => setShowRecoveryInput(true)}
              >
                {t("useRecovery")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mfa-recovery">{t("recoveryLabel")}</Label>
              <p className="text-2xs text-tertiary-foreground">{t("recoveryChallengeHint")}</p>
              <Input
                id="mfa-recovery"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                dir="ltr"
                autoComplete="one-time-code"
                className="max-w-64 font-mono tracking-wider"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={onRecover}
                loading={pending}
                disabled={recoveryInput.trim().length === 0}
              >
                {pending ? t("working") : t("recoverAction")}
              </Button>
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() => setShowRecoveryInput(false)}
              >
                {t("backToCode")}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function RecoveryCard({
  t,
  codes,
  onCopy,
  onDownload,
  onDone,
  doneLabel,
}: {
  t: T
  codes: string[]
  onCopy: () => void
  onDownload: () => void
  onDone: () => void
  doneLabel: string
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("recoveryTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("recoveryIntro")}</p>
        {codes.length > 0 ? (
          /* Numbered, tabular and one to a chip: these get written down or read
             out over a phone, and "which one was I on" is the whole failure
             mode of a bare list. The ordinal is Latin-numbered and quiet; the
             code itself is the figure. */
          <ol
            dir="ltr"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            {codes.map((c, index) => (
              <li
                key={c}
                className="flex items-center gap-3 rounded-md bg-muted px-3 py-2 font-mono text-sm"
              >
                <span className="numeric w-4 shrink-0 text-2xs text-tertiary-foreground">
                  {index + 1}
                </span>
                <span className="tracking-wider">{c}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-destructive-ink">{t("errors.recoveryFailed")}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={onCopy} disabled={codes.length === 0}>
            <CopyIcon aria-hidden />
            {t("copy")}
          </Button>
          <Button type="button" variant="outline" onClick={onDownload} disabled={codes.length === 0}>
            <DownloadIcon aria-hidden />
            {t("download")}
          </Button>
          <Button type="button" onClick={onDone}>
            {doneLabel}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ManageCard({
  t,
  factors,
  pending,
  onRemove,
  onRegenerate,
}: {
  t: T
  factors: FactorSummary[]
  pending: boolean
  onRemove: (id: string) => void
  onRegenerate: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{t("manageTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t("manageIntro")}</p>
        <ul className="flex flex-col divide-y divide-hairline border-y border-hairline">
          {factors.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="text-sm font-medium">{t("authenticatorApp")}</span>
              {/* A protected account is a HEALTHY state, and healthy states are
                  colourless here — the tick and the word are the signal, and
                  neither depends on seeing a hue. */}
              <span className="inline-flex items-center gap-1.5 rounded-chip border border-hairline px-2 py-0.5 text-2xs text-muted-foreground">
                <CheckIcon className="size-3.5" aria-hidden />
                {t("statusActive")}
              </span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="ms-auto"
                onClick={() => onRemove(f.id)}
                disabled={pending}
              >
                {t("remove")}
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button type="button" variant="outline" onClick={onRegenerate} loading={pending}>
            {pending ? t("working") : t("regenerate")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function CodeInput({
  value,
  onChange,
  onEnter,
}: {
  value: string
  onChange: (v: string) => void
  onEnter: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <Input
      ref={ref}
      id="mfa-code"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          onEnter()
        }
      }}
      dir="ltr"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="000000"
      inputSize="xl"
      wrapperClassName="max-w-52"
      className="text-center font-mono text-xl tracking-[0.4em]"
    />
  )
}
