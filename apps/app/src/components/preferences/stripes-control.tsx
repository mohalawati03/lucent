import { getTranslations } from "next-intl/server"

import { currentPath } from "@/lib/preferences"
import { readTableStripes } from "@/lib/stripes-preference"

import { setStripesPreference } from "./actions"
import { ChoiceGroup } from "./choice-group"

/**
 * The "Striped tables" toggle (founder, note 16), in the same segmented-form
 * grammar as the theme and language groups beside it. Deliberately NOT part of
 * PreferenceControls: that block also mounts on the login and invite screens,
 * where a person has no tables to stripe and the control would be noise. It
 * lives on My profile alone, next to the other appearance choices.
 *
 * The form round-trips through setStripesPreference (cookie, then the layout
 * re-renders and <html> is restamped), so it works with JavaScript disabled;
 * ChoiceGroup's optimistic pressed state is the only enhancement.
 */
export const StripesControl = async ({ className }: { className?: string }) => {
  const t = await getTranslations("preferences")
  const [striped, path] = await Promise.all([readTableStripes(), currentPath()])

  return (
    /* Unlike the theme group, whose choices name themselves ("Light", "Dark"),
       "On"/"Off" says nothing without the thing it switches — so this one
       carries its name visibly beside the track. */
    <div className={className ?? "flex flex-wrap items-center gap-2"}>
      <span className="text-xs text-muted-foreground">{t("stripes")}</span>
      <ChoiceGroup
        action={setStripesPreference}
        name="stripes"
        value={striped ? "on" : "off"}
        path={path}
        label={t("stripes")}
        choices={[
          { value: "on", label: t("stripesOn") },
          { value: "off", label: t("stripesOff") },
        ]}
      />
    </div>
  )
}
