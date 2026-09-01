"use client"

import * as React from "react"
import { MoreHorizontalIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"

/**
 * The record page's ACTIONS MENU (§6.2): the overflow behind one glyph, so a
 * record's header carries the one or two things a person does daily and not the
 * seven it can do.
 *
 * The only client component in the record wrapper, and it exists because a menu
 * needs a trigger with state. Its CONTENT is whatever the page passes —
 * <DropdownMenuItem>s built on the server, including the destructive ones, which
 * per §10 commit and offer an undo toast rather than opening an "are you sure?".
 *
 * The trigger inherits the button system's dress whole: `outline` + `icon` is
 * now the 44px white circle with the soft canvas lift — the same circular
 * chrome the workspace header wears — so the overflow glyph sits in the action
 * row as one more pill, not a smaller grey cousin beside them.
 */
export const RecordActions = ({
  label,
  children,
}: {
  /** Overrides the default "Actions" for a page that names it differently. */
  label?: string
  children: React.ReactNode
}) => {
  const t = useTranslations("chrome")
  const name = label ?? t("actions")

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={name}
          title={name}
        >
          <MoreHorizontalIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}
