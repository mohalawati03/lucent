/**
 * Phone display and the as-you-type mask (founder notes 74b and 76). The
 * organisation's number was stored exactly as typed — "+968 2456 7890" carries
 * the founder's own hand-spaced grouping — and nothing seeded it: no migration
 * writes an org phone, so the spacing is data the office entered, and data
 * entered in good faith is left alone. What changes is that nobody has to
 * hand-space a number again: the form groups digits WHILE TYPING (note 76),
 * and the same rules re-group whatever was stored when it is read back.
 *
 * THE RULE MAP. Grouping follows the country code's own convention, from a
 * tiny table of the codes an Omani office actually meets — the GCC — with a
 * sensible 3-3-4 default for any other code:
 *
 *   +968 Oman     4-4        +971 UAE      2-3-4
 *   +966 Saudi    2-3-4      +965 Kuwait   4-4
 *   +974 Qatar    4-4        +973 Bahrain  4-4
 *
 * A value that is not phone-shaped (letters, an extension, a short code with
 * punctuation) is returned exactly as typed, at every layer — a formatter that
 * "corrects" a value it does not understand is a formatter that damages it.
 */

/** Digit-grouping per country code, most specific first. Lengths are the
 *  code's own convention; digits beyond the groups' sum stay in the last
 *  group, because display grouping is not validation. */
const GROUP_RULES: { code: string; groups: number[] }[] = [
  { code: "968", groups: [4, 4] }, // Oman
  { code: "971", groups: [2, 3, 4] }, // UAE
  { code: "966", groups: [2, 3, 4] }, // Saudi Arabia
  { code: "965", groups: [4, 4] }, // Kuwait
  { code: "974", groups: [4, 4] }, // Qatar
  { code: "973", groups: [4, 4] }, // Bahrain
]

/** Any other country code: the common 3-3-4. */
const DEFAULT_GROUPS = [3, 3, 4]

/** Group a bare digit run: "24567890" → "2456 7890" under [4,4]. Digits past
 *  the rule's total ride in the final group rather than being cut. */
const groupDigits = (digits: string, groups: number[]): string => {
  const parts: string[] = []
  let rest = digits
  for (let i = 0; i < groups.length && rest.length > 0; i++) {
    const isLast = i === groups.length - 1
    const take = isLast ? rest.length : groups[i]
    parts.push(rest.slice(0, take))
    rest = rest.slice(take)
  }
  if (rest.length > 0) parts.push(rest)
  return parts.join(" ")
}

const ruleFor = (code: string): number[] =>
  GROUP_RULES.find((r) => r.code === code)?.groups ?? DEFAULT_GROUPS

/** Only these characters make a value "phone-shaped" enough to touch. */
const PHONE_SHAPED = /^[+\d\s().-]*$/

/** Collapse the separators people actually type: whitespace (JavaScript's \s
 *  already covers the NBSP), dots, hyphens and parentheses. */
const compactOf = (value: string): string => value.replace(/[\s().-]/g, "")

/**
 * Country codes are 1–3 digits. Longest listed rule first, so "+9682…" reads
 * as Oman rather than a hypothetical "+9" code; an international run that
 * matches no listed code takes its FIRST THREE digits as the code, which is
 * right for every GCC neighbour and harmless elsewhere (the default grouping
 * is display, not validation).
 */
const splitInternational = (
  digits: string
): { code: string; subscriber: string } | null => {
  if (digits.length === 0) return null
  for (const rule of GROUP_RULES) {
    if (digits.startsWith(rule.code)) {
      return { code: rule.code, subscriber: digits.slice(rule.code.length) }
    }
  }
  if (digits.length <= 3) return { code: digits, subscriber: "" }
  return { code: digits.slice(0, 3), subscriber: digits.slice(3) }
}

/**
 * The AS-YOU-TYPE formatter (note 76): pure string → string, applied on every
 * input event. It never invents a prefix and never blocks a keystroke — it
 * only re-spaces what is already there:
 *
 *   "+9682456"   → "+968 2456"        (rule map, applied progressively)
 *   "+97150123"  → "+971 50 123"
 *   "24567890"   → "2456 7890"        (bare local run: Oman's own 4-4)
 *   "+968 abc"   → returned as typed  (not phone-shaped: hands off)
 *
 * "00…" runs are left alone while typing (a trunk-dialled entry is rare and
 * ambiguous mid-keystroke); the blur/display pass below still normalises the
 * Omani ones.
 */
export const formatPhoneAsTyped = (value: string): string => {
  if (!PHONE_SHAPED.test(value)) return value
  const compact = compactOf(value)

  if (compact.startsWith("+")) {
    const digits = compact.slice(1)
    const split = splitInternational(digits)
    if (!split) return "+"
    const grouped = split.subscriber
      ? ` ${groupDigits(split.subscriber, ruleFor(split.code))}`
      : ""
    return `+${split.code}${grouped}`
  }

  if (compact.startsWith("00")) return value

  // A bare local run: Oman's own 4-4, the convention the office lives in.
  // Nine-plus bare digits are ambiguous (no code to read), so they pass
  // through unspaced rather than mis-grouped.
  if (/^\d{1,8}$/.test(compact)) return groupDigits(compact, ruleFor("968"))
  return value
}

/**
 * CARET-STABLE masking (note 76): re-spacing the value must not throw the
 * caret to the end mid-edit. The caret's position is remembered as "how many
 * significant characters (+ or digit) stand before it", the value is
 * re-formatted, and the caret lands after the same count in the new text —
 * so typing into the middle of a number stays exactly where the typist is.
 *
 * Written against the element (not React state) because the settings phone
 * field is UNCONTROLLED: the input itself carries the value the form posts,
 * so the mask writes where the form reads. A no-op when the format changes
 * nothing, so the browser never sees a phantom value swap.
 */
export const maskPhoneInput = (el: HTMLInputElement): void => {
  const raw = el.value
  const next = formatPhoneAsTyped(raw)
  if (next === raw) return

  const caret = el.selectionStart ?? raw.length
  const significant = (s: string) => s.replace(/[^+\d]/g, "").length
  const wanted = significant(raw.slice(0, caret))

  let pos = 0
  let seen = 0
  while (pos < next.length && seen < wanted) {
    if (/[+\d]/.test(next[pos])) seen++
    pos++
  }

  el.value = next
  el.setSelectionRange(pos, pos)
}

/**
 * The at-rest display pass (note 74b, widened by 76): normalises a complete
 * international or Omani-local number onto the rule map —
 * "96824567890", "+96824567890", "0096824567890" and "2456 7890" all read
 * back as "+968 2456 7890"; "+971501234567" reads "+971 50 123 4567". A
 * value that is not phone-shaped, or a bare run that is not Omani-length,
 * is returned exactly as typed.
 */
export const formatPhoneDisplay = (raw: string): string => {
  const trimmed = raw.trim()
  if (trimmed === "") return ""
  if (!PHONE_SHAPED.test(trimmed)) return trimmed

  const compact = compactOf(trimmed)

  let digits: string | null = null
  if (/^\+\d+$/.test(compact)) digits = compact.slice(1)
  else if (/^00\d+$/.test(compact)) digits = compact.slice(2)
  // A bare "968…" run someone typed without the plus: the original Omani
  // formatter accepted it, so this one keeps accepting it.
  else if (/^968\d{8}$/.test(compact)) digits = compact
  else if (/^\d{8}$/.test(compact)) digits = `968${compact}`

  if (digits === null) return trimmed
  const split = splitInternational(digits)
  if (!split || split.subscriber === "") return trimmed
  return `+${split.code} ${groupDigits(split.subscriber, ruleFor(split.code))}`
}

/**
 * The original Omani-only entry point, kept as a name because the onboarding
 * wizard and both portal contact surfaces import it. It now rides the same
 * rule map, so those surfaces read GCC numbers correctly too without any of
 * them changing a line.
 */
export const formatOmaniPhone = (raw: string): string => formatPhoneDisplay(raw)
