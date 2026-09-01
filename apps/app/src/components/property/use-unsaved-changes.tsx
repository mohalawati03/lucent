"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"

/**
 * "You have not saved this yet." — the one warning the workspace's forms owe a
 * reader, and the ONE place in the product where a confirmation is the right
 * instrument rather than an undo.
 *
 * Everything destructive in this app deletes at once and offers Undo for ten
 * seconds (§8.16, `undoToast`), because an "are you sure?" is a tax the
 * confident user resents and the nervous one clicks through anyway. Abandoning
 * a half-typed contract is the exception, and the reason is mechanical: there is
 * nothing to undo. No row was written, no id exists, the typed text lives only
 * in the DOM that is about to be torn down, so a toast offering to put it back
 * would be a lie. A question asked BEFORE the loss is the only honest form.
 *
 * ── what is watched ─────────────────────────────────────────────────────────
 * `formProps` spreads onto the <form> and marks it dirty from bubbled input and
 * change events — every Input, Textarea and file field, the DatePicker's typed
 * entry, and the hidden native <select>/<input> that Radix mounts beside a
 * SelectMenu or a Checkbox (Radix dispatches a real change event on those when
 * the value moves, and NOT on mount: its usePrevious seeds `previous` with the
 * initial value, so a form is never dirty on arrival).
 *
 * `track` covers the rest: a control the caller holds in state and that posts
 * through a hidden input — the DatePicker's calendar, the Combobox — emits no
 * DOM event the form can hear, so its setter is wrapped instead.
 *
 * ── what is caught ──────────────────────────────────────────────────────────
 *   · a reload, a close, or a link out of the app  → the browser's own prompt,
 *     via beforeunload;
 *   · any in-app link — the rail, the header, a breadcrumb, Cancel → caught in
 *     the CAPTURE phase before Next's Link sees the click, and answered with the
 *     dialog below in the office's own language (window.confirm paints its
 *     buttons in the browser's language, not the page's, §5);
 *   · `leave(href)` for the buttons that navigate by hand rather than by anchor.
 *
 * The browser's BACK button is not caught, and is not faked with a pushState
 * trap: that technique breaks the history stack it borrows, and a back gesture
 * that silently does nothing is worse than the loss it prevents.
 */
export const useUnsavedChanges = () => {
  const t = useTranslations("ui.form.unsaved")
  const router = useRouter()
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  const [target, setTarget] = useState<string | null>(null)

  const markDirty = useCallback(() => {
    if (dirtyRef.current) return
    dirtyRef.current = true
    setDirty(true)
  }, [])

  /** Say the form is settled: a successful save, or a discard the reader asked
   *  for. Must run BEFORE the navigation it precedes. */
  const release = useCallback(() => {
    dirtyRef.current = false
    setDirty(false)
  }, [])

  /** Wrap a controlled setter so choosing a date or a building counts as a
   *  change even though it posts through a hidden input. */
  const track = useCallback(
    <T,>(set: (value: T) => void) =>
      (value: T) => {
        markDirty()
        set(value)
      },
    [markDirty]
  )

  /** For Cancel and any other button that navigates by hand. */
  const leave = useCallback(
    (href: string) => {
      if (!dirtyRef.current) {
        router.push(href)
        return
      }
      setTarget(href)
    },
    [router]
  )

  useEffect(() => {
    if (!dirty) return

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      // The message is the browser's own and cannot be set; preventDefault is
      // the whole of the modern API.
      event.preventDefault()
    }

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      // A modified click opens a new tab and leaves this form standing.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as
        | HTMLAnchorElement
        | null
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      const here = window.location.pathname + window.location.search
      if (url.pathname + url.search === here) return
      event.preventDefault()
      event.stopPropagation()
      setTarget(url.pathname + url.search + url.hash)
    }

    window.addEventListener("beforeunload", onBeforeUnload)
    document.addEventListener("click", onClick, true)
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload)
      document.removeEventListener("click", onClick, true)
    }
  }, [dirty])

  const discard = () => {
    const href = target
    release()
    setTarget(null)
    if (href) router.push(href)
  }

  const dialog = (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) setTarget(null)
      }}
      size="sm"
      title={t("title")}
      description={t("body")}
      /* The whole question is the title and its description, so there is no
         body; hiding the empty one closes the band of dead space it otherwise
         holds open between the ledger rule and the answers. */
      bodyClassName="hidden"
      footer={
        <>
          {/* Staying is the quiet action AND the safe one, so it is what
              Escape, the scrim and the X already do; discarding has to be
              asked for by name. */}
          <Button type="button" variant="outline" onClick={() => setTarget(null)}>
            {t("stay")}
          </Button>
          <Button type="button" variant="destructive" onClick={discard}>
            {t("discard")}
          </Button>
        </>
      }
    />
  )

  return {
    dirty,
    /** Spread onto the <form>. */
    formProps: { onInput: markDirty, onChange: markDirty },
    markDirty,
    release,
    track,
    leave,
    /** Render once inside the form. */
    dialog,
  }
}
