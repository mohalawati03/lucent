"use client"

import { XIcon } from "lucide-react"
import { useEffect, useRef, useState, useTransition } from "react"
import { useTranslations } from "next-intl"

import { useReducedMotion } from "@/components/onboarding/use-reduced-motion"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { cn } from "@/lib/utils"
import {
  completeNpsResponse,
  dismissNps,
  submitNpsScore,
} from "@/lib/referral/actions"

/**
 * The quiet day-90 referral prompt (§8.17). ONE screen, dismissible, shown at
 * most once a year — the server decides eligibility (lib/referral/eligibility),
 * this only renders when it said yes. It is a nicety, so nothing here blocks the
 * dashboard and a failed write simply closes it.
 *
 * Branching (§8.17): 9–10 promoter → thank + ask ONLY to be a reference; 7–8 →
 * a plain thanks; 0–6 detractor → no ask, a "what would improve it?" note routed
 * to the founder. Score is recorded the instant it is picked, so an abandoned
 * follow-up still leaves the number.
 *
 * Reduced-motion-safe (the entrance fade is dropped when the reader asked for
 * less motion) and RTL-correct (logical spacing, the scale flows with the
 * script, Western digits throughout).
 */

type Step = "ask" | "reference" | "improve" | "thanks"

const SCORES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

export const NpsPrompt = () => {
  const t = useTranslations("referral")
  const reduced = useReducedMotion()
  const [pending, startTransition] = useTransition()

  const [open, setOpen] = useState(true)
  const [step, setStep] = useState<Step>("ask")
  const [score, setScore] = useState<number | null>(null)
  const [responseId, setResponseId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState("")
  // Enables the entrance transition on the first client frame only.
  const [entered, setEntered] = useState(false)

  // Deferred to the next frame (not synchronous in the effect body) so the card
  // mounts hidden and then transitions in, without a cascading render.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  // When the flow reaches its thanks screen, close it quietly after a moment so
  // the dashboard is not left carrying a spent card.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (step === "thanks") {
      closeTimer.current = setTimeout(() => setOpen(false), 4000)
    }
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current)
    }
  }, [step])

  if (!open) return null

  const pickScore = (value: number) => {
    setScore(value)
    startTransition(async () => {
      const result = await submitNpsScore(value)
      if (!result.ok) {
        setOpen(false)
        return
      }
      setResponseId(result.id ?? null)
      // 9–10 promoter, 7–8 passive, 0–6 detractor.
      if (value >= 9) setStep("reference")
      else if (value >= 7) setStep("thanks")
      else setStep("improve")
    })
  }

  const answerReference = (wouldReference: boolean) => {
    if (!responseId) {
      setStep("thanks")
      return
    }
    startTransition(async () => {
      await completeNpsResponse(responseId, { wouldReference })
      setStep("thanks")
    })
  }

  const sendFeedback = () => {
    if (!responseId) {
      setStep("thanks")
      return
    }
    startTransition(async () => {
      await completeNpsResponse(responseId, { feedback })
      setStep("thanks")
    })
  }

  const dismiss = () => {
    setOpen(false)
    // Fire-and-forget: the card is gone regardless, and the row keeps it gone
    // until next year.
    startTransition(async () => {
      await dismissNps()
    })
  }

  return (
    <Card
      role="region"
      aria-label={t("title")}
      className={cn(
        "relative mb-4 border-border/70 bg-card",
        !reduced && "transition-[opacity,transform] duration-300 ease-out",
        !reduced && !entered && "translate-y-1 opacity-0",
        !reduced && entered && "translate-y-0 opacity-100"
      )}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("dismiss")}
        className="absolute end-2 top-2 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11"
      >
        <XIcon className="size-4" aria-hidden />
      </button>

      {step === "ask" && (
        <>
          <CardHeader>
            <CardTitle className="pe-8 text-base">{t("title")}</CardTitle>
            <CardDescription>{t("question")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-1.5">
              {SCORES.map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={pending}
                  onClick={() => pickScore(value)}
                  aria-label={t("scoreLabel", { score: value })}
                  aria-pressed={score === value}
                  className={cn(
                    "inline-flex h-9 min-w-9 flex-1 items-center justify-center rounded-md border border-border bg-card px-2 text-sm tabular-nums transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:min-w-11",
                    score === value && "border-primary bg-primary text-primary-foreground"
                  )}
                >
                  {value}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{t("notLikely")}</span>
              <span>{t("veryLikely")}</span>
            </div>
          </CardContent>
        </>
      )}

      {step === "reference" && (
        <>
          <CardHeader>
            <CardTitle className="pe-8 text-base">{t("promoterThanksTitle")}</CardTitle>
            <CardDescription>{t("referenceQuestion")}</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button type="button" disabled={pending} onClick={() => answerReference(true)}>
              {t("yes")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => answerReference(false)}
            >
              {t("no")}
            </Button>
          </CardContent>
        </>
      )}

      {step === "improve" && (
        <>
          <CardHeader>
            <CardTitle className="pe-8 text-base">{t("improveTitle")}</CardTitle>
            <CardDescription>{t("improveBody")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <label htmlFor="nps-feedback" className="sr-only">
              {t("improveTitle")}
            </label>
            <textarea
              id="nps-feedback"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder={t("improvePlaceholder")}
              className="w-full resize-y rounded-md border border-input bg-card px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
            <div className="flex gap-2">
              <Button type="button" disabled={pending} onClick={sendFeedback}>
                {t("improveSubmit")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => setStep("thanks")}
              >
                {t("skip")}
              </Button>
            </div>
          </CardContent>
        </>
      )}

      {step === "thanks" && (
        <>
          <CardHeader>
            <CardTitle className="pe-8 text-base">{t("thanksTitle")}</CardTitle>
            <CardDescription>
              {score !== null && score >= 9 ? t("referenceThanks") : t("thanks")}
            </CardDescription>
          </CardHeader>
        </>
      )}
    </Card>
  )
}
