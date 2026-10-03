/**
 * What a voice note says, as fields (founder brief §3): the founder speaks a
 * building into the phone at a red light — "عشرين شقة وأربع محلات، سبع طوابق،
 * للإيجار، الرقم تسعة وتسعين أربعة وأربعين…" — and this turns the transcript
 * into the pin's fields. It only ever FILLS: the database writes a finding into
 * an empty field and never over one the founder typed, and the capture stays in
 * the review queue until a person confirms it.
 *
 * Pure and dependency-free so it can be read in one sitting and run anywhere.
 * Numbers come in three spellings in Omani speech and in a speech model's
 * output alike — Western digits, Arabic-Indic digits, and words ("تسعة",
 * "وتسعين", "طعش") — and all three are read.
 */

export type ExtractedFields = {
  sign_phone?: string
  sign_phone_2?: string
  offers?: "rent" | "sale" | "both"
  has_shops?: boolean
  has_apartments?: boolean
  has_offices?: boolean
  units_estimate?: number
  shops_estimate?: number
  floors?: number
  sign_present?: boolean
  kind?: "residential" | "commercial" | "mixed" | "villa_compound" | "under_construction"
}

/** Arabic-Indic and Persian digits to ASCII. */
export const toAsciiDigits = (s: string): string =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

/** Spelling-insensitive Arabic: one alef, one yaa, taa marbuta as haa, no tatweel or diacritics. */
export const normalizeArabic = (s: string): string =>
  toAsciiDigits(s)
    .replace(/[ً-ْٰ]/g, "")
    .replace(/ـ/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()

// ── number words (normalized spellings) ────────────────────────────────────

const UNITS: Record<string, number> = {
  صفر: 0,
  واحد: 1,
  واحده: 1,
  اثنين: 2,
  اثنان: 2,
  ثنين: 2,
  اتنين: 2,
  ثلاثه: 3,
  ثلاث: 3,
  تلاته: 3,
  تلات: 3,
  اربعه: 4,
  اربع: 4,
  خمسه: 5,
  خمس: 5,
  سته: 6,
  ست: 6,
  سبعه: 7,
  سبع: 7,
  ثمانيه: 8,
  ثمان: 8,
  ثمنيه: 8,
  ثماني: 8,
  تمانيه: 8,
  تسعه: 9,
  تسع: 9,
}

const TEENS: Record<string, number> = {
  عشره: 10,
  عشر: 10,
  احدعش: 11,
  احدعشر: 11,
  اثنعش: 12,
  اثنعشر: 12,
  ثنعش: 12,
  ثلاثطعش: 13,
  ثلطعش: 13,
  تلطعش: 13,
  اربعطعش: 14,
  اربعتعش: 14,
  خمسطعش: 15,
  خمستعش: 15,
  سطعش: 16,
  ستطعش: 16,
  سبعطعش: 17,
  سبعتعش: 17,
  ثمنطعش: 18,
  ثمانطعش: 18,
  تسعطعش: 19,
  تسعتعش: 19,
}

const TENS: Record<string, number> = {
  عشرين: 20,
  عشرون: 20,
  ثلاثين: 30,
  ثلاثون: 30,
  تلاتين: 30,
  اربعين: 40,
  اربعون: 40,
  خمسين: 50,
  خمسون: 50,
  ستين: 60,
  ستون: 60,
  سبعين: 70,
  سبعون: 70,
  ثمانين: 80,
  ثمانون: 80,
  تمانين: 80,
  تسعين: 90,
  تسعون: 90,
}

const HUNDREDS: Record<string, number> = {
  ميه: 100,
  مئه: 100,
  مايه: 100,
  ميتين: 200,
  مئتين: 200,
  مئتان: 200,
  ثلاثميه: 300,
  ثلاثمئه: 300,
  اربعميه: 400,
  اربعمئه: 400,
  خمسميه: 500,
  خمسمئه: 500,
}

const wordValue = (word: string): number | null => {
  const w = word
  if (w in UNITS) return UNITS[w]
  if (w in TEENS) return TEENS[w]
  if (w in TENS) return TENS[w]
  if (w in HUNDREDS) return HUNDREDS[w]
  return null
}

/** A token read as a number: digits, or a number word, with the conjunction و peeled off. */
const tokenNumber = (token: string): { value: number; digits: string; word: boolean } | null => {
  if (/^\d+$/.test(token)) return { value: Number(token), digits: token, word: false }
  const bare = token.startsWith("و") && token.length >= 2 ? token.slice(1) : token
  if (/^\d+$/.test(bare)) return { value: Number(bare), digits: bare, word: false }
  const v = wordValue(token) ?? wordValue(bare)
  if (v === null) return null
  return { value: v, digits: String(v), word: true }
}

type Chunk = { value: number; digits: string; start: number; end: number }

/**
 * Group the tokens into spoken numbers. "تسعه وتسعين" is ONE number (99),
 * "مية وعشرين" is 120, and "تسعه تسعه" is two (9, 9) — which is how a phone
 * number spoken digit by digit, or in pairs, comes out of a speech model.
 */
const numberChunks = (tokens: string[]): Chunk[] => {
  const out: Chunk[] = []
  let i = 0
  while (i < tokens.length) {
    const first = tokenNumber(tokens[i])
    if (!first) {
      i += 1
      continue
    }
    let value = first.value
    let digits = first.digits
    let end = i
    // compose word numbers: unit + و + tens (99), hundreds + و + rest (120)
    if (first.word) {
      let j = i + 1
      while (j < tokens.length && tokens[j].startsWith("و")) {
        const next = tokenNumber(tokens[j])
        if (!next || !next.word) break
        const composable =
          (value < 10 && next.value >= 20 && next.value < 100 && next.value % 10 === 0) ||
          (value >= 100 && value % 100 === 0 && next.value < 100) ||
          (value >= 20 && value < 100 && value % 10 === 0 && next.value < 10)
        if (!composable) break
        value += next.value
        digits = String(value)
        end = j
        j += 1
      }
    }
    out.push({ value, digits, start: i, end })
    i = end + 1
  }
  return out
}

/** Omani mobile and fixed-line numbers: eight digits; mobiles start 7 or 9. */
const OMANI_MOBILE = /^[79]\d{7}$/

/** Strip the country code a speaker or a sign may include. */
const stripCountryCode = (digits: string): string => {
  if (digits.startsWith("00968") && digits.length === 13) return digits.slice(5)
  if (digits.startsWith("968") && digits.length === 11) return digits.slice(3)
  return digits
}

/**
 * Every phone number in the text. Consecutive spoken numbers are joined —
 * "99 44 55 66", "9 9 4 4 5 5 6 6", "تسعه وتسعين اربعه واربعين…" — and a run
 * that makes exactly eight digits starting 7 or 9 is a number; one that opens
 * with the country code (968 or 00968) has to make the whole international
 * length first, so "968 9944 5566" is read as 99445566 and not as 96899445.
 * Order of appearance kept, duplicates dropped.
 */
export const findPhones = (text: string): string[] => {
  const norm = normalizeArabic(text).replace(/(\d)[\s\-.]+(?=\d)/g, "$1 ")
  const tokens = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const chunks = numberChunks(tokens)
  const found: string[] = []

  let i = 0
  while (i < chunks.length) {
    let run = chunks[i].digits
    let j = i
    const grow = (target: number) => {
      while (run.length < target && chunks[j + 1] && chunks[j + 1].start === chunks[j].end + 1) {
        j += 1
        run += chunks[j].digits
      }
    }

    let phone: string | null = null
    const international = run.startsWith("00968") ? 13 : run.startsWith("968") ? 11 : 0
    if (international) {
      const saved = { run, j }
      grow(international)
      const local = stripCountryCode(run)
      if (run.length === international && OMANI_MOBILE.test(local)) phone = local
      else ({ run, j } = saved)
    }
    if (!phone) {
      grow(8)
      if (run.length === 8 && OMANI_MOBILE.test(run)) phone = run
    }

    if (phone) {
      if (!found.includes(phone)) found.push(phone)
      i = j + 1
    } else {
      i += 1
    }
  }
  return found
}

/** The number spoken right before a noun ("عشرين شقه"), or a dual form ("شقتين" = 2). */
const countBefore = (tokens: string[], nouns: RegExp, duals: RegExp): number | undefined => {
  for (let i = 0; i < tokens.length; i += 1) {
    let t = tokens[i]
    if (t.startsWith("و") && t.length > 2 && (nouns.test(t.slice(1)) || duals.test(t.slice(1)))) t = t.slice(1)
    if (duals.test(t)) return 2
    if (!nouns.test(t)) continue
    const window = tokens.slice(Math.max(0, i - 4), i)
    const last = numberChunks(window).at(-1)
    if (last && last.end === window.length - 1 && last.value > 0 && last.value < 10000) return last.value
  }
  return undefined
}

export const extractFields = (transcript: string): ExtractedFields => {
  const out: ExtractedFields = {}
  const text = transcript ?? ""
  if (!text.trim()) return out
  const norm = normalizeArabic(text)
  const tokens = norm.split(/[^\p{L}\p{N}]+/u).filter(Boolean)

  const phones = findPhones(text)
  if (phones[0]) out.sign_phone = phones[0]
  if (phones[1]) out.sign_phone_2 = phones[1]

  const rent = /(للايجار|ايجار|اجار|للاجار|للتاجير|تاجير)/.test(norm)
  const sale = /(للبيع|بيع)/.test(norm)
  if (rent && sale) out.offers = "both"
  else if (rent) out.offers = "rent"
  else if (sale) out.offers = "sale"

  const SHOP = /^(محل|محلات|دكان|دكاكين|معرض|معارض)$/
  const SHOP_DUAL = /^(محلين|دكانين|معرضين)$/
  const FLAT = /^(شقه|شقق|شقات)$/
  const FLAT_DUAL = /^(شقتين)$/
  const FLOOR = /^(طابق|طوابق|دور|ادوار|طوابيق)$/
  const FLOOR_DUAL = /^(طابقين|دورين)$/
  const OFFICE = /^(مكتب|مكاتب)$/

  const has = (re: RegExp) => tokens.some((t) => re.test(t) || (t.startsWith("و") && re.test(t.slice(1))))

  if (has(SHOP) || has(SHOP_DUAL)) out.has_shops = true
  if (has(FLAT) || has(FLAT_DUAL)) out.has_apartments = true
  if (has(OFFICE)) out.has_offices = true

  const units = countBefore(tokens, FLAT, FLAT_DUAL)
  if (units !== undefined) out.units_estimate = units
  const shops = countBefore(tokens, SHOP, SHOP_DUAL)
  if (shops !== undefined) out.shops_estimate = shops
  const floors = countBefore(tokens, FLOOR, FLOOR_DUAL)
  if (floors !== undefined && floors <= 300) out.floors = floors

  if (/(ما فيه لوحه|ما في لوحه|بدون لوحه|لا توجد لوحه|مافي لوحه|مافيه لوحه|ما عليه لوحه)/.test(norm)) {
    out.sign_present = false
  } else if (/لوحه|لافته|يافطه/.test(norm) || phones.length > 0) {
    out.sign_present = true
  }

  if (/(تحت الانشاء|قيد الانشاء|تحت البناء|قيد البناء)/.test(norm)) out.kind = "under_construction"
  else if (/(فيلا|فلل|فله)/.test(norm)) out.kind = "villa_compound"
  else if (/(مختلط|سكني تجاري|تجاري سكني)/.test(norm)) out.kind = "mixed"
  else if (/تجاري/.test(norm)) out.kind = "commercial"
  else if (/سكني/.test(norm)) out.kind = "residential"

  return out
}
