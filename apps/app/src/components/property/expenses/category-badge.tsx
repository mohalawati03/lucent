import {
  WrenchIcon,
  ZapIcon,
  Building2Icon,
  ShieldIcon,
  SparklesIcon,
  LockIcon,
  BriefcaseIcon,
  TagIcon,
  ArrowUpDownIcon,
  FuelIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"

import type { ExpenseCategory } from "./schema"

type IconType = typeof WrenchIcon

/**
 * The expense category as a small badge carrying an icon and the word. A category
 * is not a status, so it never takes one of the reserved semantic status tones
 * (§6, §12): the eight categories read in a quiet neutral, each told apart by its
 * own icon and label rather than by hue, so the meaning survives for a reader who
 * cannot separate the colours.
 */
const CATEGORY_ICON: Record<ExpenseCategory, IconType> = {
  maintenance: WrenchIcon,
  lifts: ArrowUpDownIcon,
  generator: FuelIcon,
  utilities: ZapIcon,
  municipality: Building2Icon,
  insurance: ShieldIcon,
  cleaning: SparklesIcon,
  security: LockIcon,
  management_fee: BriefcaseIcon,
  other: TagIcon,
}

export const ExpenseCategoryBadge = ({
  category,
  label,
}: {
  category: ExpenseCategory
  label: string
}) => {
  const Icon = CATEGORY_ICON[category] ?? TagIcon
  return (
    <Badge variant="outline">
      <Icon aria-hidden />
      {label}
    </Badge>
  )
}
