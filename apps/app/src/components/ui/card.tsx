import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A card: pure white on the beige page, NO border (founder, note 21) — the
 * reference's cards are planes lifted by light, not boxes closed by lines. The
 * warm ground does ALL of the work now (founder, shadow sweep: no shadows
 * anywhere in the platform but the sidebar): white on the beige already reads
 * as raised, and the 1px seat plus wide ambient the card used to carry are
 * gone with every other decorative elevation.
 */
function Card({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"div"> & { size?: "default" | "sm" }) {
  return (
    <div
      data-slot="card"
      data-size={size}
      className={cn(
        "group/card flex flex-col gap-(--card-spacing) rounded-lg bg-card py-(--card-spacing) text-sm text-card-foreground [--card-spacing:--spacing(4)] data-[size=sm]:[--card-spacing:--spacing(3)]",
        className
      )}
      {...props}
    />
  )
}

/**
 * The title slot, optionally closed by THE LEDGER RULE.
 *
 * The rule is emitted as the header's SIBLING rather than inside it, and that is
 * load-bearing: `ledger-rule` insets itself 1rem from the surface's inline-start
 * edge, and inside the header's own padding box it would inset 1rem from the
 * padding instead — a 32px inset that agrees with no other rule in the app. As a
 * sibling it measures from the card's edge, exactly as it does under a page
 * title, which is the entire point of a signature: the same line, in the same
 * place, on every surface.
 *
 * Off by default, because the cards that predate the prop already write the
 * <hr> themselves and two rules would draw two lines.
 */
function CardHeader({
  ledger = false,
  className,
  ...props
}: React.ComponentProps<"div"> & { ledger?: boolean }) {
  return (
    <>
      <div
        data-slot="card-header"
        className={cn(
          "grid auto-rows-min items-start gap-1 px-(--card-spacing) has-data-[slot=card-action]:grid-cols-[1fr_auto]",
          className
        )}
        {...props}
      />
      {ledger && <hr className="ledger-rule" />}
    </>
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("heading text-base", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-(--card-spacing)", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center gap-2 px-(--card-spacing)",
        className
      )}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
