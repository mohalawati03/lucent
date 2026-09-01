"use client"

import * as React from "react"
import { Dialog } from "radix-ui"
import { useTranslations } from "next-intl"
import { XIcon } from "lucide-react"

import {
  dialogContentVariants,
  overlayMotionClass,
  overlayScrimClass,
  type DialogContentVariants,
} from "@/components/shared/overlay"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * THE MODAL — a real component, not a class string (§ overlays).
 *
 * Until now `shared/overlay.tsx` exported the GEOMETRY of a dialog and four call
 * sites each wired their own Radix root, their own title, their own close button
 * and their own footer. Those strings still work and still say the same thing;
 * this is the rest of the dialog, written once:
 *
 *   - focus TRAP while it is open, focus RETURNED to whatever opened it on close,
 *     Escape to close, the page behind it scroll-locked — all Radix Dialog's, not
 *     hand-rolled, because a hand-rolled focus trap is a bug with a deadline;
 *   - NEAR-FULLSCREEN below sm and a centred card from sm up, so a long form is
 *     never a tiny box behind a phone keyboard;
 *   - a titled header with THE LEDGER RULE under it, a body that scrolls on its
 *     own so the title band and the Save row stay put, and a footer that stacks
 *     to full-width buttons on a phone and sits at the inline end on a laptop;
 *   - 200ms in, 200ms out (the brief's 150-250ms band), a fade and a 3% settle —
 *     breathing, not travelling — zeroed for anyone who asks for no motion.
 *
 * FOCUS ORDER is deliberate: the close X is the LAST child of the content and
 * absolutely positioned, so Radix's initial focus lands on the first field of the
 * form rather than on a dismiss button. A person opening "Record a payment"
 * should be typing, not tabbing.
 *
 * `<Modal>` is the composed one-liner most call sites want. The parts below it
 * are exported for the unusual dialog (a wizard that owns its own header, a
 * palette that is only a search field) — the same arrangement `ui/select-menu.tsx`
 * uses, so composing one primitive teaches you all of them.
 */

const ModalRoot = Dialog.Root
const ModalTrigger = Dialog.Trigger
const ModalClose = Dialog.Close
const ModalPortal = Dialog.Portal

/**
 * FOCUS RETURN, done by hand — and the reason is worth writing down, because it
 * looks like something Radix already does.
 *
 * Radix's FocusScope remembers `document.activeElement` when the surface mounts
 * and focuses it again when the surface unmounts. In THIS app that remembered
 * element is always `<body>`: by the time the scope's passive effect runs, the
 * dialog has already hidden the rest of the document from assistive technology
 * and the browser has blurred the button that was clicked. So every dialog in the
 * workspace — the help overlay, the bounce dialog, the command palette, measured
 * before this was written — dropped a keyboard user at the top of the page on
 * close, which is a long way back to a row they were three tabs into.
 *
 * So the opener is captured by hand, and WHERE it is captured is the whole trick.
 * It has to happen when the SURFACE mounts, which is not when `<ModalContent>`
 * mounts: that renders a Radix Portal holding nothing until the dialog opens, so a
 * layout effect up there would run once, at page load, and remember the body.
 * Hence a CHILD of the content, mounted and unmounted with it, whose layout effect
 * runs on every open — and runs BEFORE Radix's passive effect moves focus into the
 * surface, because layout effects go first. It renders nothing.
 *
 * `onCloseAutoFocus` then puts focus back there instead of on the body. One frame
 * of delay because the document is still being un-hidden as the event fires, and a
 * containment check because the opener is often a row action whose row has just
 * been deleted — in which case there is nothing to go back to and the body is the
 * honest answer.
 */
const OpenerCapture = ({
  openerRef,
}: {
  openerRef: React.RefObject<HTMLElement | null>
}) => {
  React.useLayoutEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null
  }, [openerRef])

  return null
}

const useOpenerRestore = () => {
  const openerRef = React.useRef<HTMLElement | null>(null)

  const onCloseAutoFocus = React.useCallback((event: Event) => {
    if (event.defaultPrevented) return
    /* Radix's own restore is the thing being replaced; letting it run first would
       park focus on the body for a frame. */
    event.preventDefault()
    const opener = openerRef.current
    if (!opener || !document.contains(opener)) return
    requestAnimationFrame(() => {
      opener.focus({ preventScroll: true })
      /* The document is still being un-hidden as this fires; if the first attempt
         was refused, the next frame is not. */
      if (document.activeElement !== opener) {
        requestAnimationFrame(() => opener.focus({ preventScroll: true }))
      }
    })
  }, [])

  return { openerRef, onCloseAutoFocus }
}

/** The scrim. Glass, place 2 of 3. */
const ModalOverlay = ({
  className,
  ...props
}: React.ComponentProps<typeof Dialog.Overlay>) => (
  <Dialog.Overlay
    data-slot="modal-overlay"
    className={cn("no-print", overlayScrimClass, overlayMotionClass, className)}
    {...props}
  />
)

/**
 * The surface. Portals itself and brings its own scrim, so a call site cannot
 * forget one; `scroll: "inner"` because the header and footer are pinned and
 * `ModalBody` is what moves.
 *
 * `showClose` is on by default. A modal on a phone has no window chrome and no
 * visible page behind it to click away from, so the X is the only obvious exit.
 */
const ModalContent = ({
  className,
  children,
  size,
  showClose = true,
  overlayClassName,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof Dialog.Content> &
  Pick<DialogContentVariants, "size"> & {
    showClose?: boolean
    overlayClassName?: string
  }) => {
  const t = useTranslations("ui.overlay")
  const { openerRef, onCloseAutoFocus: restoreFocus } = useOpenerRestore()

  return (
    <ModalPortal>
      <ModalOverlay className={overlayClassName} />
      <Dialog.Content
        data-slot="modal-content"
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          restoreFocus(event)
        }}
        className={cn(
          "no-print",
          dialogContentVariants({ size, scroll: "inner" }),
          overlayMotionClass,
          "data-[state=open]:zoom-in-97 data-[state=closed]:zoom-out-95",
          className
        )}
        {...props}
      >
        <OpenerCapture openerRef={openerRef} />
        {children}
        {showClose && (
          /* Last in the DOM, first in the corner: absolute placement keeps it
             out of the initial focus path (see the note above) while it still
             reads as part of the title row. `end-2 top-2` is logical, so it
             sits on the left in Arabic without a second declaration. */
          <Dialog.Close asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("close")}
              className="absolute end-2 top-2"
            >
              <XIcon aria-hidden />
            </Button>
          </Dialog.Close>
        )}
      </Dialog.Content>
    </ModalPortal>
  )
}

/**
 * The title band: the title, an optional description, and the ledger rule under
 * it — the signature in one of the places the brief names for it.
 *
 * `pe-8` reserves the close button's corner so a long title never runs under it,
 * in either direction.
 */
const ModalHeader = ({
  title,
  description,
  className,
  children,
  ...props
}: /* `title` on a <div> is the browser's tooltip attribute, a string. The header's
      title is a heading and can be an element (a name with a status badge beside
      it), so the DOM's meaning of the word is dropped rather than intersected
      with — the intersection is what makes `string & ReactNode`, a type nothing
      satisfies. */
Omit<React.ComponentProps<"div">, "title"> & {
  title: React.ReactNode
  description?: React.ReactNode
}) => (
  <div
    data-slot="modal-header"
    className={cn("flex shrink-0 flex-col gap-3", className)}
    {...props}
  >
    <div className="flex flex-col gap-1 pe-8">
      <Dialog.Title className="heading text-base">{title}</Dialog.Title>
      {description && (
        <Dialog.Description className="text-sm text-muted-foreground">
          {description}
        </Dialog.Description>
      )}
      {children}
    </div>
    <hr className="ledger-rule" />
  </div>
)

/**
 * The part that moves. `min-h-0` is what lets a flex child scroll at all; the
 * negative inline margins let a scrollbar sit at the card's edge rather than
 * inside its padding, and the matching padding puts the content back where it
 * was.
 */
const ModalBody = ({ className, ...props }: React.ComponentProps<"div">) => (
  <div
    data-slot="modal-body"
    className={cn(
      "-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:-mx-5 sm:px-5",
      className
    )}
    {...props}
  />
)

/**
 * The action row. One column of full-width buttons on a phone (a thumb, not a
 * cursor, and no horizontal room to waste), a row pinned to the inline END from
 * sm up. Children in reading order — the quiet action first, the commit last —
 * which puts the commit at the bottom on a phone and at the far edge on a
 * laptop, correct in both directions with no branch.
 */
const ModalFooter = ({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) => (
  <div
    data-slot="modal-footer"
    className="flex shrink-0 flex-col gap-3"
    {...props}
  >
    {/* The signature above every action row, the same hairline that underlines
        the title. */}
    <hr className="ledger-rule" />
    <div
      className={cn(
        "flex flex-col gap-2 [&>*]:w-full sm:flex-row sm:justify-end sm:[&>*]:w-auto",
        className
      )}
    >
      {children}
    </div>
  </div>
)

type ModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  /** Strongly recommended: it is what a screen reader hears after the title. */
  description?: React.ReactNode
  size?: DialogContentVariants["size"]
  /** The action row. Quiet action first, commit last. */
  footer?: React.ReactNode
  showClose?: boolean
  className?: string
  /** Classes for the scrolling body, e.g. a form's own layout. */
  bodyClassName?: string
  children?: React.ReactNode
  /** Fires when Escape, the scrim or the X asks to close, before it closes. */
  onEscapeKeyDown?: React.ComponentProps<typeof Dialog.Content>["onEscapeKeyDown"]
  onInteractOutside?: React.ComponentProps<typeof Dialog.Content>["onInteractOutside"]
}

const Modal = ({
  open,
  onOpenChange,
  title,
  description,
  size,
  footer,
  showClose,
  className,
  bodyClassName,
  children,
  onEscapeKeyDown,
  onInteractOutside,
}: ModalProps) => (
  <ModalRoot open={open} onOpenChange={onOpenChange}>
    <ModalContent
      size={size}
      showClose={showClose}
      className={className}
      /* Radix points aria-describedby at its Description by default and warns
         when none is rendered. A modal with no description says so explicitly —
         the difference between "this one has none on purpose" and a console nag
         every call site learns to ignore — and one WITH a description keeps the
         link untouched. */
      {...(description ? {} : { "aria-describedby": undefined })}
      onEscapeKeyDown={onEscapeKeyDown}
      onInteractOutside={onInteractOutside}
    >
      <ModalHeader title={title} description={description} />
      <ModalBody className={bodyClassName}>{children}</ModalBody>
      {footer && <ModalFooter>{footer}</ModalFooter>}
    </ModalContent>
  </ModalRoot>
)

export {
  Modal,
  useOpenerRestore,
  OpenerCapture,
  ModalRoot,
  ModalTrigger,
  ModalPortal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalClose,
}
