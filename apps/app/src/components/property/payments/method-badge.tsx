import {
  BanknoteIcon,
  CreditCardIcon,
  GlobeIcon,
  LandmarkIcon,
  ScrollTextIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"

import type { PaymentMethod } from "./schema"

type IconType = typeof BanknoteIcon

/**
 * How the money arrived (§8.5), as a small badge carrying an icon and the word.
 * A method is not a status, so it never takes one of the reserved semantic
 * status tones (§6, §12): the five methods read in a quiet neutral, each told
 * apart by its own icon and label rather than by hue. That keeps colour for the
 * things that need a person to act, and leaves the method legible to a reader
 * who cannot separate the tones.
 */
const METHOD_ICON: Record<PaymentMethod, IconType> = {
  cash: BanknoteIcon,
  cheque: ScrollTextIcon,
  bank_transfer: LandmarkIcon,
  card: CreditCardIcon,
  online: GlobeIcon,
}

export const PaymentMethodBadge = ({
  method,
  label,
}: {
  method: PaymentMethod
  label: string
}) => {
  const Icon = METHOD_ICON[method] ?? BanknoteIcon
  return (
    <Badge variant="outline">
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
