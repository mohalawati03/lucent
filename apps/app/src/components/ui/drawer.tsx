"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Dialog } from "radix-ui"
import { useTranslations } from "next-intl"
import { XIcon } from "lucide-react"

import { overlayMotionClass } from "@/components/shared/overlay"
import { Button } from "@/components/ui/button"
import {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  OpenerCapture,
  useOpenerRestore,
} from "@/components/ui/modal"
import { cn } from "@/lib/utils"

/**
 * THE DRAWER — a side sheet entering from the INLINE END (§ overlays).
 *
 * Same overlay grammar as the Modal, on purpose: the same Radix Dialog underneath
 * (focus trap, Escape, focus returned, scroll lock), the same scrim, and literally
 * the same header, body and footer parts — `DrawerHeader` IS `ModalHeader`. A
 * person who has met one has met both, and the two cannot drift apart, because
 * there is only one implementation of the shared half.
 *
 * WHEN A DRAWER RATHER THAN A MODAL: when the record behind it must stay visible
 * and legible — an edit panel beside the row it belongs to, a filter panel, a
 * detail peek from a table. A modal is for a decision that owns the screen.
 *
 * DIRECTION. It enters from the end edge, which is the RIGHT in English and the
 * LEFT in Arabic, with no branch at the call site: `end-0` is `inset-inline-end`,
 * `border-s` is the inline-start border. A TRANSFORM cannot be written
 * logically, so the travel is the one direction-aware pair of declarations in
 * this file — +100% out to the end edge in LTR, -100% in RTL — the same single
 * override the workspace drawer and the Toggle knob each need, for the same
 * reason.
 *
 * MOTION. 200ms in, 200ms out, inside the brief's 150-250ms band. A side sheet is
 * the one surface that HAS to travel (it is named after the edge it comes from),
 * so this is the exception to breathing-not-travelling, and it is still one short
 * transform on the compositor. The custom properties are the enter/exit keyframes'
 * own inputs from interaction.css, so reduced motion zeroes it with everything
 * else.
 */

const drawerContentVariants = cva(
  [
    /* Full height on the end edge. `inset-y-0` compiles to the logical
       `inset-block` in Tailwind v4 and `end-0` to `inset-inline-end`, so the
       sheet is pinned to the reading-END edge in both directions. */
    "fixed inset-y-0 end-0 z-50 flex flex-col gap-4 border-s border-border bg-card p-4 shadow-xl sm:p-5",
    /* Never wider than the phone it is on. */
    "w-[calc(100vw-2rem)]",
    /* Enter from the end edge, exit back to it. `--lucent-enter-translate-x` and
       its exit twin are what the shared keyframes read. */
    "data-[state=open]:[--lucent-enter-translate-x:100%] data-[state=closed]:[--lucent-exit-translate-x:100%]",
    "rtl:data-[state=open]:[--lucent-enter-translate-x:-100%] rtl:data-[state=closed]:[--lucent-exit-translate-x:-100%]",
  ].join(" "),
  {
    variants: {
      size: {
        sm: "sm:w-[22rem]",
        default: "sm:w-[28rem]",
        lg: "sm:w-[34rem]",
      },
    },
    defaultVariants: { size: "default" },
  }
)

type DrawerContentVariants = VariantProps<typeof drawerContentVariants>

const DrawerRoot = Dialog.Root
const DrawerTrigger = Dialog.Trigger
const DrawerClose = Dialog.Close
const DrawerPortal = Dialog.Portal

const DrawerContent = ({
  className,
  children,
  size,
  showClose = true,
  overlayClassName,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof Dialog.Content> &
  DrawerContentVariants & {
    showClose?: boolean
    overlayClassName?: string
  }) => {
  const t = useTranslations("ui.overlay")
  /* The same hand-rolled focus return as the Modal, and for the same reason —
     see the note in modal.tsx. */
  const { openerRef, onCloseAutoFocus: restoreFocus } = useOpenerRestore()

  return (
    <DrawerPortal>
      {/* The Modal's scrim, not a second one: same 40% + 1px blur, same fade. */}
      <ModalOverlay className={overlayClassName} />
      <Dialog.Content
        data-slot="drawer-content"
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          restoreFocus(event)
        }}
        className={cn(
          "no-print",
          drawerContentVariants({ size }),
          overlayMotionClass,
          className
        )}
        {...props}
      >
        <OpenerCapture openerRef={openerRef} />
        {children}
        {showClose && (
          /* Last in the DOM so Radix's initial focus lands on the first field
             rather than on the way out. */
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
    </DrawerPortal>
  )
}

/* The shared half of the grammar, under the drawer's names. One implementation,
   two surfaces — see the note at the top. */
const DrawerHeader = ModalHeader
const DrawerBody = ModalBody
const DrawerFooter = ModalFooter

type DrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  size?: DrawerContentVariants["size"]
  /** The action row. Quiet action first, commit last. */
  footer?: React.ReactNode
  showClose?: boolean
  className?: string
  bodyClassName?: string
  children?: React.ReactNode
}

/** The composed one-liner, matching `<Modal>` prop for prop. */
const Drawer = ({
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
}: DrawerProps) => (
  <DrawerRoot open={open} onOpenChange={onOpenChange}>
    <DrawerContent
      size={size}
      showClose={showClose}
      className={className}
      {...(description ? {} : { "aria-describedby": undefined })}
    >
      <DrawerHeader title={title} description={description} />
      <DrawerBody className={bodyClassName}>{children}</DrawerBody>
      {footer && <DrawerFooter>{footer}</DrawerFooter>}
    </DrawerContent>
  </DrawerRoot>
)

export {
  Drawer,
  DrawerRoot,
  DrawerTrigger,
  DrawerPortal,
  DrawerContent,
  DrawerHeader,
  DrawerBody,
  DrawerFooter,
  DrawerClose,
  drawerContentVariants,
}
