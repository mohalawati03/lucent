/**
 * Where to centre the map in §8.14 step 7. The spec wants the pin dropped on a
 * map "centred on his governorate", never an address typed into a field, so the
 * office never gives up copying an Omani address. A brand-new org has no
 * governorate on file yet, so the wizard offers Oman's governorates as quick
 * jumps and defaults to Muscat, the likeliest, letting him pan from there.
 *
 * Coordinates are each governorate's principal town, zoom tuned so the town
 * fills the frame. Labels are not here: they render through next-intl
 * (property.onboarding.governorate.*) so both languages stay in the message
 * files like every other string.
 */

export type Governorate = {
  key: string
  lat: number
  lng: number
  zoom: number
}

export const GOVERNORATES: Governorate[] = [
  { key: "muscat", lat: 23.588, lng: 58.408, zoom: 12 },
  { key: "dhofar", lat: 17.019, lng: 54.089, zoom: 12 },
  { key: "musandam", lat: 26.199, lng: 56.256, zoom: 12 },
  { key: "buraimi", lat: 24.249, lng: 55.793, zoom: 13 },
  { key: "dakhiliyah", lat: 22.925, lng: 57.529, zoom: 12 },
  { key: "northBatinah", lat: 24.34, lng: 56.709, zoom: 12 },
  { key: "southBatinah", lat: 23.673, lng: 57.913, zoom: 12 },
  { key: "southSharqiyah", lat: 22.567, lng: 59.528, zoom: 12 },
  { key: "northSharqiyah", lat: 22.693, lng: 58.79, zoom: 12 },
  { key: "dhahirah", lat: 23.297, lng: 56.512, zoom: 12 },
  { key: "wusta", lat: 20.463, lng: 56.508, zoom: 11 },
]

/** The default centre: Muscat, the capital and the likeliest office location. */
export const DEFAULT_CENTER = GOVERNORATES[0]

/** Fold a stored governorate to its key form: spaces dropped, lower-cased, so
 *  "Muscat", "muscat" and "North Batinah" all reach "muscat"/"northbatinah". */
const foldGovernorate = (value: string) => value.replace(/\s+/g, "").toLowerCase()

const GOVERNORATE_KEY_BY_FOLD = new Map(
  GOVERNORATES.map((g) => [foldGovernorate(g.key), g.key])
)

/**
 * Localise a stored governorate for display (§5). Governorate is one of Oman's
 * eleven, carried in the messages as property.onboarding.governorate.*, but the
 * building and organisation forms store it as free text, so a value seeded or
 * typed in English ("Muscat") would otherwise print English on an Arabic page.
 * When the stored value resolves to a known governorate it renders through the
 * message tree in the reader's language; anything unrecognised is shown as typed.
 *
 * `t` must be scoped to the property.onboarding namespace.
 */
export const localiseGovernorate = (
  value: string | null | undefined,
  t: (key: string) => string
): string | null => {
  if (!value) return null
  const key = GOVERNORATE_KEY_BY_FOLD.get(foldGovernorate(value))
  return key ? t(`governorate.${key}`) : value
}
