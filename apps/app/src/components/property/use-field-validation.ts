"use client"

import { useCallback, useRef, useState } from "react"

/**
 * VALIDATE ON BLUR, NOT ON KEYSTROKE.
 *
 * A form that marks a field red on the third character of an email address is
 * telling the reader they are wrong while they are still typing it. So nothing
 * is judged until the field is LEFT — and once a field carries a message, that
 * message is re-checked on every subsequent blur, so a correction clears it at
 * the moment the reader looks away, not on the next submit.
 *
 * ── one schema, three places ────────────────────────────────────────────────
 * The rules are not restated here. Each form hands in the SAME zod schema its
 * server action runs (§14 rule 5) and the same FormData reader, so blur, submit
 * and the server agree by construction: this can only refuse what the action
 * would have refused, never widen it, and the server stays the authority.
 *
 * It also replaces the browser's own gate. The forms that used `required` on an
 * <input> got a native bubble painted in the BROWSER's language — an English
 * "Please fill out this field" in an Arabic office (§5) — and the selects that
 * carried `required` lose it entirely on the way to SelectMenu, whose hidden
 * native <select> is visually hidden and therefore cannot legally host a bubble
 * at all. `noValidate` plus `check()` on submit is the same guard in the page's
 * own language, on every control, including the ones that are no longer native.
 *
 * ── the codes ───────────────────────────────────────────────────────────────
 * A zod issue becomes one of three shared messages — required, tooLong (with the
 * real maximum), invalid — EXCEPT where the form's own namespace already has a
 * better word for it. contract and payment carry codes like `endBeforeStart` and
 * `contractRequired`; those are declared in `ownCodes` and pass through to the
 * form's `errors.*` messages untouched, because "The end date must be after the
 * start date" beats "Check this" and already exists in both languages.
 */

type ZodIssueLike = {
  code?: string
  path: PropertyKey[]
  message?: string
  origin?: string
  minimum?: unknown
  maximum?: unknown
}

type SchemaLike<T> = {
  safeParse: (value: T) => { success: boolean; error?: { issues: readonly ZodIssueLike[] } }
}

/** `own` means the code belongs to the form's own `errors.*` namespace. */
export type FieldIssue = { code: string; own: boolean; max?: string }
export type FieldIssues = Record<string, FieldIssue>

const classify = (
  issue: ZodIssueLike,
  /** What was actually submitted for this field, so an EMPTY one is reported as
   *  empty whatever rule happened to catch it: `z.string().uuid()` on a blank
   *  select raises invalid_format, and "Check this and enter a valid value" is
   *  the wrong sentence for a control nobody has touched. */
  submitted: unknown,
  ownCodes?: ReadonlySet<string>
): FieldIssue => {
  // A refine that names its own code wins, when the form knows the word.
  if (issue.message && ownCodes?.has(issue.message)) {
    return { code: issue.message, own: true }
  }
  if (submitted == null || (typeof submitted === "string" && submitted.trim() === "")) {
    return { code: "required", own: false }
  }
  if (
    issue.code === "too_small" &&
    issue.origin === "string" &&
    Number(issue.minimum) <= 1
  ) {
    return { code: "required", own: false }
  }
  if (issue.code === "too_big" && issue.origin === "string") {
    // A STRING, never a number: next-intl would render 4000 as ٤٠٠٠ in Arabic,
    // and this product writes Western digits in both languages.
    return { code: "tooLong", own: false, max: String(issue.maximum ?? "") }
  }
  return { code: "invalid", own: false }
}

export const useFieldValidation = <T>({
  schema,
  read,
  ownCodes,
}: {
  schema: SchemaLike<T>
  /** The action's own FormData reader, mirrored client-side. */
  read: (formData: FormData) => T
  ownCodes?: ReadonlySet<string>
}) => {
  const [issues, setIssues] = useState<FieldIssues>({})
  /* THE SUBMIT-ONLY COPY, and it exists for exactly one caller: useErrorFocus,
     which treats a NEW OBJECT as "a fresh verdict arrived" and moves focus to
     the first errored field. Feeding it `issues` would hand it a new object on
     every blur, so leaving an empty required field would bounce the caret
     straight back into it and the reader could never tab past. Focus is moved
     when someone tried to SAVE and could not; a blur only ever speaks. */
  const [submitIssues, setSubmitIssues] = useState<FieldIssues | null>(null)
  /** Read in event handlers that must not re-run on every keystroke. */
  const issuesRef = useRef<FieldIssues>({})

  const apply = useCallback((next: FieldIssues) => {
    issuesRef.current = next
    setIssues(next)
  }, [])

  const run = useCallback(
    (form: HTMLFormElement): FieldIssues => {
      const values = read(new FormData(form))
      const parsed = schema.safeParse(values)
      if (parsed.success || !parsed.error) return {}
      const bag = values as Record<string, unknown>
      const out: FieldIssues = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]
        if (typeof key === "string" && !(key in out)) {
          out[key] = classify(issue, bag?.[key], ownCodes)
        }
      }
      return out
    },
    [schema, read, ownCodes]
  )

  /** Spread onto the <form>: React's onBlur rides focusout, which bubbles, so
   *  one handler covers every control in the form including ones added later. */
  const onBlur = useCallback(
    (event: React.FocusEvent<HTMLFormElement>) => {
      const form = event.currentTarget
      const name = (event.target as HTMLElement & { name?: string }).name
      if (!name) return
      const all = run(form)
      const current = issuesRef.current
      // Only the field just left may GAIN a message; every field that already
      // shows one is re-checked, so a fix elsewhere clears as soon as it is
      // fixed. Untouched fields stay silent.
      const next: FieldIssues = {}
      for (const key of Object.keys(current)) {
        if (all[key]) next[key] = all[key]
      }
      if (all[name]) next[name] = all[name]
      else delete next[name]
      apply(next)
    },
    [run, apply]
  )

  /** On submit: judge everything. Returns true when the form may be posted. */
  const check = useCallback(
    (form: HTMLFormElement) => {
      const all = run(form)
      apply(all)
      const failed = Object.keys(all).length > 0
      setSubmitIssues(failed ? all : null)
      return !failed
    },
    [run, apply]
  )

  /** Re-judge ONLY the fields already carrying a message, without letting any
   *  field gain one. It exists for the controls that commit by CLICK rather
   *  than by leaving — a picked radio row, a chosen calendar day — where focus
   *  never exits through a named control, so the blur handler above cannot
   *  hear the correction and a fixed field would sit red until the next save.
   *  Call it after the new value has landed in the DOM (an effect on the
   *  state it posts through), and it keeps the same promise blur makes for
   *  typed fields: a correction clears at the moment it is made. */
  const revalidate = useCallback(
    (form: HTMLFormElement) => {
      const current = issuesRef.current
      if (Object.keys(current).length === 0) return
      const all = run(form)
      const next: FieldIssues = {}
      for (const key of Object.keys(current)) {
        if (all[key]) next[key] = all[key]
      }
      apply(next)
    },
    [run, apply]
  )

  const clear = useCallback(() => {
    apply({})
    setSubmitIssues(null)
  }, [apply])

  return { issues, submitIssues, formProps: { onBlur }, check, clear, revalidate }
}
