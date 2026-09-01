/**
 * The six preset palettes offered as large swatches (§8.14 step 4, the colours
 * step, reused here in the org profile so the two pickers agree). Each is a
 * primary/accent pair of raw hexes; contrast.ts adjusts them per palette before
 * they ship, so a pale choice is still made readable. The names are message
 * keys under property.settings.branding.presets.
 */

export type Preset = { key: string; primary: string; accent: string }

export const BRAND_PRESETS: Preset[] = [
  { key: "slate", primary: "#2B3242", accent: "#3C4FA6" },
  { key: "emerald", primary: "#1F4D3A", accent: "#2E8B67" },
  { key: "sand", primary: "#5A4632", accent: "#B08246" },
  { key: "maroon", primary: "#4A2130", accent: "#9E3B52" },
  { key: "ocean", primary: "#173A54", accent: "#2E7BA6" },
  { key: "plum", primary: "#3A2A4D", accent: "#7A4FA0" },
]
