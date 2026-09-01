import * as React from "react"

import { EmptyState } from "@/components/shared/empty-state"

/**
 * The portal's quiet empty (founder note 77). The workspace's dashed edge is a
 * builder's mark — "content will arrive here" — aimed at the office manager
 * who will do the arriving. A tenant or landlord cannot add a payment or a
 * document, so the mark would be an instruction to nobody; the portal's empty
 * is a soft translucent plane sunk into the wool instead, centred for the
 * phone it is read on, saying only what is not there. Same component
 * underneath, so the semantics (heading, body, one action) never fork.
 */
export const PortalEmpty = ({
  title,
  body,
  action,
}: {
  title: string
  body?: string
  action?: React.ReactNode
}) => (
  <EmptyState
    title={title}
    body={body}
    action={action}
    className="items-center border-transparent bg-card/55 px-6 py-12 text-center"
  />
)
