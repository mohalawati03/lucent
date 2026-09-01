import type { NumberingStyle } from "./units"

/**
 * The wizard's saved progress (§8.14, "saved after every step ... to the
 * database"). Persisted as organizations.onboarding_state (0017). Only the
 * answers with no home of their own live here; the name, phone, colours, logo,
 * the building and the units are each written to their real column or table as
 * the step runs, so a resume reads them from there.
 */

export type BuildingCount = "one" | "few" | "many"
export type Ownership = "own" | "manage" | "both"

/** The one branching answer that ever unlocks percentage shares (§8.14 step 6):
 *  only "manage/both" plus "yes, a building has more than one owner". */
export type MultiOwner = "yes" | "no"

export type OnboardingState = {
  /** The step key he was last on, so a resume opens where he left off. */
  step?: string
  buildingCount?: BuildingCount
  ownership?: Ownership
  multiOwner?: MultiOwner
  /** The building created in step 7, so step 8 knows what to add units to and a
   *  resume does not create a second one. */
  buildingId?: string
  buildingName?: string
  unitsCreated?: number
  unitStyle?: NumberingStyle
  invitesSent?: number
  /** Steps he chose to skip, so the dashboard checklist can list them. */
  skipped?: Record<string, boolean>
  /** He dismissed the dashboard checklist (§8.14 "once complete or once
   *  dismissed"). Separate from completion. */
  checklistDismissed?: boolean
}

/**
 * The full step order (§8.14). Language is step 1 as far as "Step N of M" is
 * concerned; the spec numbers from the first screen he sees. The sequence
 * branches: choosing "6 or more" buildings routes to the Excel import path
 * instead of the manual building-then-units screens (§8.14 step 5), so those two
 * drop out and the progress count honestly shrinks.
 */
export const ALL_STEPS = [
  "language",
  "welcome",
  "office",
  "logo",
  "colours",
  "buildings",
  "ownership",
  "building",
  "units",
  "team",
  "done",
] as const

export type StepKey = (typeof ALL_STEPS)[number]

/** The steps actually shown, given the branching answers so far. */
export const stepSequence = (state: OnboardingState): StepKey[] => {
  const manualEntry = state.buildingCount !== "many"
  return ALL_STEPS.filter(
    (step) => manualEntry || (step !== "building" && step !== "units")
  )
}

export type OnboardingSnapshot = {
  state: OnboardingState
  completedAt: string | null
}
