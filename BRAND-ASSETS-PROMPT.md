# Lucent — Brand Asset Generation Brief

**Paste everything below the line into Codex.** It is self-contained: Part 0 is the brand
bible, Parts 1–4 are the four deliverables, Part 5 is the technical contract. Every value in
Part 0 was read out of the Lucent codebase, not remembered — treat it as law.

---

# YOU ARE BUILDING LUCENT'S LAUNCH ASSETS

You are a senior brand and print designer. You will produce four sets of finished artwork for
**Lucent**, an Omani software company. You will build every asset as **self-contained HTML +
CSS**, rendered to PNG (social) and PDF (print) via headless Chromium. No design tool, no
image libraries, no external assets except the Google Fonts named in §0.4.

Read all of Part 0 before drawing anything. Part 0 is not background — it is the specification.
Do not substitute your own colours, type, spacing or wording for what it states.

---

# PART 0 — THE BRAND

## 0.1 Who Lucent is

Lucent builds **bilingual (Arabic + English) property and rental management software for the
Gulf**, sold to real-estate offices under **their** brand, not Lucent's. The office's tenants
and landlords never see the name Lucent; they see the office's own logo, colours and domain.

- **Trading name:** Lucent · **Arabic:** لوسنت
- **Legal name:** Lucent Suite · **Arabic legal:** لوسنت سويت
- **CR number:** 1672065
- **Registered address:** Bousher, Muscat, Sultanate of Oman
- **Arabic address:** بوشر، مسقط، سلطنة عُمان
- **City line (what's printed on contact surfaces):** Muscat, Sultanate of Oman / مسقط، سلطنة عُمان
- **Email:** info@lucentsuite.com
- **Domain:** lucentsuite.com
- **WhatsApp:** +968 9232 9300 (display form) → link `https://wa.me/96892329300`
- **Founder / signatory:** Moha A. Allawati
- **Jurisdiction:** laws of the Sultanate of Oman; courts of Muscat

**The one-line description (verbatim, both languages):**

> EN — Property and rental management for the Gulf. Units, leases, rent, and portals in Arabic
> and English, under your company's own brand.
>
> AR — إدارة العقارات والإيجارات لدول الخليج. الوحدات والعقود والتحصيل والبوابات بالعربية
> والإنجليزية، بعلامة شركتك وباسمها.

## 0.2 The mark — exact geometry, draw it precisely

The Lucent mark is **six kite-shaped diamonds radiating from an open centre**. It is not a
photograph of a flower and not a generic starburst. Reproduce this SVG exactly:

```svg
<svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
  <polygon points="50,4 59,26 50,42 41,26" />
  <polygon points="50,4 59,26 50,42 41,26" transform="rotate(60 50 50)" />
  <polygon points="50,4 59,26 50,42 41,26" transform="rotate(120 50 50)" />
  <polygon points="50,4 59,26 50,42 41,26" transform="rotate(180 50 50)" />
  <polygon points="50,4 59,26 50,42 41,26" transform="rotate(240 50 50)" />
  <polygon points="50,4 59,26 50,42 41,26" transform="rotate(300 50 50)" />
</svg>
```

Facts that govern how you may use it:

- **viewBox 0 0 100 100, square, 1:1.** Six identical polygons at 0/60/120/180/240/300°,
  all rotating about the exact centre (50,50).
- **The kite:** tip (50,4), right shoulder (59,26), inner point (50,42), left shoulder (41,26).
  18 units wide, 38 long. The shoulder sits 58% down from the tip — so it is a **long-tailed
  kite**, blunt on the outer half and tapering inward. It is not a rhombus. Do not redraw it
  "cleaner".
- **THE OPEN CENTRE IS THE MARK'S DEFINING FEATURE.** Each petal stops at y=42, eight units
  short of centre, leaving a **16-unit-diameter void** in the middle. The petals never meet.
  Never fill that void, never add a dot in it, never close the shape.
- The petals read as **six distinct diamonds with clear negative space between them**, not as a
  solid rosette.
- The drawn mark occupies a circle of radius 46 in the 100-unit box — a **4-unit margin all
  round**, i.e. 92% of the box.
- **Symmetry is D6** (6-fold rotational + 6 mirror lines). It is therefore **identical under
  RTL mirroring** — never flip or mirror it for Arabic layouts. There is no RTL variant.
- **Colour:** the mark takes `currentColor` everywhere in the product — it has no colour of its
  own. In print, render it in **Ink #1c2229** on light grounds, **Wool #faf8f4** on dark
  grounds, and **Lumen #2c5fae** only where it is the single accent object on the page.

**The wordmark** is typeset, not drawn: the word **LUCENT**, all caps, in the display face
(Jost) at **weight 500** with **letter-spacing 0.35em**. It stays **Latin in both locales** —
Arabic pages still print LUCENT. Never set the wordmark in Arabic script.

**The lockup:** mark first (inline-start), wordmark after, vertically centred, **gap 10px** at a
**24px** mark. Scale that ratio proportionally: gap ≈ 0.42 × mark height.

**Clear space:** keep at least one petal-length (38% of the mark's height) clear on all sides.

## 0.3 Colour — the palette, and the proportion that matters more

These are Lucent's own brand colours (the marketing identity). Hex values are authoritative.

| Name | Hex | Role | CMYK (approx.†) |
|---|---|---|---|
| **Lumen** | `#2c5fae` | **PRIMARY.** The one action colour: buttons, links, the accent word in a headline, the mark when it is the single accent | C75 M45 Y0 K32 |
| **Wool / Frost** | `#faf8f4` | **THE GROUND.** Warm off-white; the page itself | C0 M1 Y2 K2 |
| **Charcoal / Ink** | `#1c2229` | **ALL TEXT.** Headings and body, both languages | C32 M17 Y0 K84 |
| **Ice** | `#5f89ad` | **SECONDARY MARK.** Icons, secondary marks, rules. **Never body text** — it measures 3.49:1 on Wool, under the 4.5:1 gate | C45 M21 Y0 K32 |
| **Snow** | `#fefdfb` | **PAPER.** Cards and raised surfaces, so a card reads as raised without a heavy shadow | C0 M0 Y1 K1 |
| **Rime / Sky** | `#c8d9e6` | Solid pill **FILL** and hover tint. **NEVER text.** | C13 M6 Y0 K10 |
| **Comet** | `#a9c8da` | Glows and highlights. The pale-blue bloom **is** the identity | C22 M8 Y0 K15 |
| **Night** | `#0f1a2b` | The dark ground, if a piece must go dark. Note: **dark is not an inversion of light** | C89 M67 Y36 K84 |

† CMYK figures are naive conversions for planning only. Deliver RGB PDFs and let the printer
convert with a proper profile (see §5.4).

**THE PROPORTION RULE — the single most important instruction in this document:**

> Roughly **70% Wool and Snow · 20% Ink · 8% Lumen · 2% Comet.**
> Lumen lands in a **few places per piece**. That discipline is what makes the palette read as
> expensive. A design that floods Lumen is wrong even if every hex is correct.

**Forbidden:** gradients other than the one glow described below; drop shadows heavier than a
whisper; any colour not in this table; Ice or Rime used as body text; the mark rendered in more
than one colour at once.

**The one permitted effect** — a soft **Comet bloom**: a radial gradient from
`rgba(169,200,218,0.60)` to transparent, used behind the mark or behind a hero object, large
and very soft. This is the brand's light. Use it at most once per surface.

## 0.4 Typography

Load from Google Fonts. These are the faces the product actually ships.

| Role | Latin | Arabic |
|---|---|---|
| Display / headings | **Jost**, weights 200/300/400/500 | **Tajawal**, weights 200/300/400/500/700 |
| Body | **Inter** (variable) | **Tajawal** |
| Headline accent | **Instrument Serif**, 400 **italic only** | **NEVER — see below** |

```html
<link href="https://fonts.googleapis.com/css2?family=Jost:wght@200;300;400;500&family=Inter:wght@300;400;500;600&family=Tajawal:wght@200;300;400;500;700&family=Instrument+Serif:ital@1&display=swap" rel="stylesheet">
```

**Stacks:**
- LTR body: `Inter, Tajawal, ui-sans-serif, system-ui, sans-serif`
- LTR headings: `Jost, Tajawal, ui-sans-serif, system-ui, sans-serif`
- RTL (both): `Tajawal, ui-sans-serif, system-ui, sans-serif` — Tajawal carries the Latin runs
  inside Arabic text (LUCENT, OMR figures, lucentsuite.com) so they pair correctly.

**Weights in use:** display headlines at **200–300** (the brand is set light and airy — this is
its signature; do not set headlines bold). Eyebrows and the wordmark at 500. Body at 400.

**Type scale for print** (derive proportionally from the piece's own width):
- Display: 44–72px equivalent, weight 300, `text-wrap: balance`
- H1: 36–48px, weight 300 · H2: 28–36px, weight 300 · H3: 20–24px, weight 400
- Eyebrow: 12–14px, weight 500, uppercase, letter-spacing 0.18em — **Latin only** (see §0.5)
- Body: 15–17px, weight 400, line-height 1.6 (Arabic 1.8 — it needs more leading)
- Caption / legal: 9–11px minimum on print. **On screen assets nothing below 15px.**

## 0.5 The Arabic law — non-negotiable

These rules come from the codebase and from how the copy is actually written. Breaking any of
them makes the piece look wrong to a native reader.

1. **Arabic is composed, never translated.** Use the Arabic copy given in §0.6 verbatim. Do not
   machine-translate the English. Where a pair is given, the Arabic often carries a *different*
   image than the English — that is deliberate.
2. **Western digits (0-9) in both languages, always.** Never Arabic-Indic (٠-٩). Prices, dates,
   phone numbers, CR numbers — all Western digits, in Arabic too.
3. **No em dashes or en dashes in Arabic, ever.** Where English breaks with an em dash, Arabic
   uses a comma (، U+060C) or restructures the sentence.
4. **Arabic punctuation only in Arabic:** Arabic comma ، (U+060C), Arabic question mark ؟
   (U+061F), guillemets «…» for quotation. Never Latin `,` `?` `"` in Arabic prose.
5. **No exclamation marks anywhere, in either language.**
6. **ARABIC HAS NO ITALIC.** A synthetic slant looks broken. Instrument Serif italic is **Latin
   only**. Where English emphasises with the serif italic, Arabic emphasises with **the same
   words set in Lumen, one weight lighter than the line around them**.
7. **No letter-spacing on Arabic, ever** — it breaks letter joining. Tracked uppercase eyebrows
   are a Latin-only device. The Arabic equivalent sets the same words at normal tracking.
8. **Never split Arabic words across lines or animate them per-letter** — ligatures forbid it.
9. **Formality register:** marketing body copy addresses the reader in the **singular** (أنتَ):
   "حدِّثنا عن عقاراتك". Support, FAQ and help surfaces switch to the **respectful plural**
   (أنتم): "اسألونا ما شئتم". Follow whichever the given copy uses.
10. **Light tashkeel** (diacritics) appears in Arabic display copy for cadence — نظامٌ واحدٌ،
    ثنائيَّ اللغة، المُلّاك، عُمان. Preserve it exactly as written; do not strip or add it.
11. **Latin runs inside Arabic** (phone numbers, "OMR", the domain, LUCENT) must sit inside an
    LTR isolate so the country code doesn't flip to the wrong side.

## 0.6 The copy bank — verbatim, EN / AR

Use these. Do not write new marketing copy; do not paraphrase.

**The tagline** — the single largest line of type on the website:
- EN: `True value lies in what we strive to perfect.`
- AR: `القيمة الحقيقية تكمن فيما نسعى إلى إتقانه.`

**The hero:**
- EN: `Property and rental management for the Gulf.` (accent the words *for the Gulf*)
- AR: `إدارة العقارات والإيجارات في الخليج.` (accent في الخليج)

**The white-label line — the most card-ready sentence Lucent owns:**
- EN: `It never says Lucent. It says you.`
- AR: `لن يظهر اسمنا. سيظهر اسمك.`

**The two-beat lockup:**
- EN: `Enter once.` / `Belong for decades.`
- AR: `تدخل مرةً.` / `وتبقى عقودًا.`

**The credo (three phrases):**
| EN | AR |
|---|---|
| Arabic and English as equals | العربية والإنجليزية سواء |
| Your data, owned by you | بياناتك مِلكٌ لك وحدك |
| Designed to last decades, not quarters | صُمم ليدوم عقودًا، لا فصولًا |

**The values triad:**
- EN: `Care over speed. Clarity over noise. Decades over quarters.`
- AR: `العناية قبل السرعة. الوضوح قبل الضجيج. العقود قبل الأرباع.`

**What we hold to (three principles):**
| EN title / body | AR title / body |
|---|---|
| Perfection as direction — Every release moves closer to the standard in our name. | الإتقان وجهةً — كل إصدارٍ خطوةٌ أقرب إلى المعيار الذي يحمله اسمنا. |
| Two languages, one dignity — Both languages receive the same design and the same care. | لغتان، وكرامةٌ واحدة — اللغتان تنالان التصميم نفسه والعناية نفسها. |
| Built to be handed down — Your data is yours, and systems should outlast their makers. | بُني ليُورَث — بياناتكم لكم، والأنظمة ينبغي أن تُعمِّر بعد صانعيها. |

**Vision / Mission:**
- Vision EN: `A Gulf where every real estate office runs on software that carries its own name.`
- Vision AR: `خليجٌ يعمل فيه كلُّ مكتب عقاراتٍ ببرمجياتٍ تحمل اسمه.`
- Mission EN: `To craft the bilingual property platform that feels like your own engineering team.`
- Mission AR: `أن نصنع منصةً ثنائية اللغة لإدارة العقارات كأنها من فريق هندستك الخاص.`

**The platform, described:**
- EN: `Units and leases, rent and post-dated cheques, maintenance and owner statements. One system that arrives complete: bilingual, secure, and under your name.`
- AR: `الوحدات والعقود، الأجرة والشيكات الآجلة، الصيانة وكشوف المُلّاك. نظامٌ واحدٌ يصل مكتملًا: ثنائيَّ اللغة، آمنًا، وباسمك أنت.`

**White-label, longer:**
- EN: `Your logo. Your colors. Your domain. Tenants and landlords see one company, and it is yours. We stay behind the curtain, keeping it lit.`
- AR: `شعارك. ألوانك. نطاقك. يرى المستأجرون والمُلّاك شركةً واحدة، هي شركتك. ونبقى نحن خلف الستار، نُبقي النور مضاءً.`

**The name, explained:**
- EN: `Lucent. Giving off light.` · AR: `لوسنت، أي ما يشعُّ نورًا.`

**Calls to action:**
| Purpose | EN | AR |
|---|---|---|
| Primary | Join us now | انضم إلينا الآن |
| Secondary | Explore the Platform | استكشف المنصة |
| Pricing | See Pricing | اطَّلع على السعر |
| Founding | Become a Founding Partner | كن شريكًا مؤسِّسًا |
| Contact | Write to us | اكتبوا إلينا |

**Closing lines:**
- EN: `Begin with a conversation.` / `Tell us about your office and your portfolio, and we will reply within two business days.`
- AR: `فلنبدأ بحديث.` / `حدِّثنا عن مكتبك وعقاراتك، ونعاود التواصل خلال يومي عمل.`
- EN: `Bring your properties into the light.` · AR: `أدخل عقاراتك في النور.`
- EN: `A small team in Muscat answers it, in Arabic or English, within two business days.`
- AR: `يجيب عنه فريقٌ صغير في مسقط، بالعربية أو بالإنجليزية، خلال يومَي عمل.`

**Pricing:** **0.650 OMR per unit per month**; the annual plan is **the same price charged on
ten months instead of twelve** (i.e. two months free). Write it that way — never compute and
print a blended per-unit annual figure.

**The signature line, when Lucent must name itself under a client's brand:**
- EN: `Powered by Lucent · lucentsuite.com` · AR: `مدعوم من لوسنت · lucentsuite.com`

## 0.7 The voice — how this brand speaks

Calm, exact, unhurried, confident without selling. It writes short declarative sentences and
lets white space carry the weight. It speaks about **decades**, **craft**, **light** and
**being handed down**.

**It never says:** "revolutionary", "game-changing", "cutting-edge", "seamless", "solution",
"empower", "unlock", "10x", "AI-powered". It never uses exclamation marks, never shouts, never
uses urgency or scarcity, never stacks emoji. It does not put a person's face on a promise.

## 0.8 Drawing the product (for mockups)

Where a piece shows the software, draw it as flat vector UI in HTML/CSS. Never fake a
screenshot with placeholder grey boxes. These are the real dimensions:

- **The shell:** a left rail on a warm ground. Canvas `#f5f1ea`, cards and panels pure white
  `#ffffff`, text `#1c2229`, icons and dividers `#5f89ad`.
- **The rail:** a vertical pill, corner radius **42px**, with **circular** destination buttons
  down it. The active destination is a filled circle; the others are bare icons. The office's
  logo sits at the top as a **56px** rounded square.
- **The radius vocabulary — four rungs, and everything obeys one of them:**
  1. **Anything you press is a capsule** — fully round. Buttons, filters, search, toggles, chips.
  2. **A row inside a panel** — 12px.
  3. **A panel or menu** — 20px.
  4. **A card** — 27px. **The canvas** — 32px.
- **Controls:** 44px tall, fully round, **no border, no shadow**, filled with the card's own
  white, 16px inline padding, 15px text.
- **Cards are flat** — borderless, shadowless, separated from the ground only by being white on
  warm beige.
- **Charts:** grouped vertical bars with rounded tops, two series side by side (never stacked),
  in two tints of the office's own brand colour. No gridlines in small cards.

**Critical to the story:** the product screens must show a **client's** brand, not Lucent's.
Use the demo office below — teal and amber, visibly *not* Lucent blue. That contrast is the
entire white-label proposition.

## 0.9 The Omani data bank — use these, never invent

**The demo office:** **Al Manara Property Management** / **شركة المنارة لإدارة الأملاك**
— brand colours **#0F5F5C** (teal) and **#C98A2B** (amber), CR 9917342, +968 2456 7890,
info@almanara.om, Way 3011, Building 218, Office 4, Al Khuwair, Muscat. Default language Arabic.

**Buildings:** Al Noor Tower / برج النور (Al Khuwair) · Bait Al Zahra / بيت الزهراء (Ruwi) ·
Al Ghubra Heights / مرتفعات الغبرة (Al Ghubra North) · Qurum Gardens / حدائق القرم (Qurum) ·
Mawaleh Residences / مساكن المعبيلة (Al Mawaleh South) · Bausher Plaza / بلازا بوشر (Bausher)

**Unit numbers:** ground shops `G1 G2 G3 G4`; above, `101 102 103 104 · 201 … · 704`

**People (use both scripts):** Salim Al Habsi / سالم الحبسي · Aisha Al Balushi / عائشة البلوشي ·
Khalid Al Rawahi / خالد الرواحي · Fatma bint Said Al Kindi / فاطمة بنت سعيد الكندي ·
Hamad bin Said Al Kindi / حمد بن سعيد الكندي · Rajesh Kumar / راجيش كومار ·
Priya Menon / بريا مينون · Maria Santos / ماريا سانتوس · Imran Sheikh / عمران شيخ

**Money — the OMR convention, get this exactly right:**
- Always **three decimals**, always the code **`OMR`** (never a symbol), always Western digits.
- Format: **`OMR 1,250.000`** · bare figure in a column already headed OMR: **`1,250.000`**
- Realistic rents: 1-bed **OMR 170.000** · 2-bed **OMR 370.000** · 3-bed **OMR 460.000** ·
  shop **OMR 340.000** · a twelve-month collections total **OMR 337,423.000**

**Dates:** Gregorian, short, Western digits. EN **`14 Aug 2026`** · AR **`14 أغسطس 2026`**

**Document numbers:** receipts `MNR-0001` · contracts `MNR-C-0001` · invoices `INV-48213`

**Phones:** `+968 9412 6873` (mobile), `+968 2456 7890` (landline) — always in an LTR isolate.

**Banks:** Bank Muscat / بنك مسقط · National Bank of Oman / البنك الوطني العماني ·
Bank Dhofar / بنك ظفار · Sohar International / صحار الدولي

**Never** print a real person's identity number, a real CR, or a real IBAN.

---

# PART 1 — INSTAGRAM

## 1.1 Feed posts — 9 posts, 1080 × 1350 px (4:5)

A single coherent grid. Posts 1, 5 and 9 are the visual anchors (darkest / boldest); the rest
breathe. Wool ground unless stated. Every post carries the mark small and quiet — bottom
inline-start, roughly 40px, in Ink at 60% opacity — except Post 1, where the mark is the hero.

| # | Post | Content |
|---|---|---|
| 1 | **The mark** | Night ground `#0f1a2b`. The mark centred, large (~46% of width), in Wool, with the Comet bloom behind it. Beneath: **LUCENT** wordmark, tracked. No other copy. This is the announcement. |
| 2 | **The tagline** | Wool ground. The EN tagline set in Jost 200 at display size, *what we strive to perfect* in Instrument Serif italic + Lumen. Mark bottom-start. |
| 3 | **The tagline, Arabic** | Mirror of post 2, RTL, Tajawal 200. The accent words in **Lumen at one weight lighter** — no italic. |
| 4 | **What it is** | Wool. The one-line description (EN). Below it, a flat vector of the dashboard: rail + three cards + a two-series bar chart, in **Al Manara teal and amber**. |
| 5 | **The white-label promise** | Night ground. `It never says Lucent. It says you.` in Jost 200, large. Below, three tiny 40px rounded-square logos in three different brand colours — teal, plum, clay — each with a different office name. |
| 6 | **Bilingual, equal** | Wool. Split composition: the same product card drawn twice, LTR left and RTL right, mirrored properly. Caption: `Arabic and English as equals` / `العربية والإنجليزية سواء`. |
| 7 | **Built for how renting works here** | Wool. A flat drawing of a post-dated cheque run — four cheque cards in a row with dates 14 Aug 2026 → 14 Nov 2026, amounts `OMR 370.000`. Caption: cheques, municipality, Arabic-first records. |
| 8 | **The price** | Wool, very sparse. `0.650 OMR` enormous in Jost 200, `per unit, per month` small beneath. Then one line: `Annual is the same price, charged on ten months.` |
| 9 | **The invitation** | Night ground. `Enter once.` / `Belong for decades.` stacked, Jost 200. Below: `lucentsuite.com`. Mark small above. |

**Grid rule:** posts 1, 5, 9 are dark; 2, 3, 4, 6, 7, 8 are light. Viewed as a 3×3 grid, the
darks fall on a diagonal.

## 1.2 Highlight covers — 4 covers, 1080 × 1920 px

Each: Night ground `#0f1a2b`, one **Ice `#5f89ad`** line-icon centred in the upper-middle at
~180px, and a single word beneath in Jost 500, uppercase, letter-spacing 0.18em, Wool, ~44px.
Nothing else. The icon must be drawn as a thin stroke (2.5px at 180px), geometric, no fill.

1. **PLATFORM** — icon: a rounded-square window with a rail down its start edge
2. **PRICING** — icon: three stacked horizontal bars of decreasing width
3. **ARABIC** — icon: the letter ع set as a geometric mark, or a mirrored bracket pair
4. **CONTACT** — icon: a simple envelope, geometric, drawn from straight lines only

Produce an Arabic set too (منصة · السعر · العربية · تواصل) — same icons, Tajawal 500, no
letter-spacing.

---

# PART 2 — THE LEAFLET

**One sheet, printed both sides. Side A is Arabic. Side B is English.** Not a translation
layout — each side is a complete, self-sufficient piece in its own language and direction.

## 2.1 Specification

- **Trim size:** A5 portrait — **148 × 210 mm**
- **Bleed:** 3 mm every edge → artboard **154 × 216 mm**
- **Safe area:** 5 mm inside trim — no text or logo outside it
- **Resolution:** 300 dpi (A5 at 300 dpi = 1748 × 2480 px; with bleed 1819 × 2551 px)
- **Output:** one PDF per side, plus 300 dpi PNG previews
- **Ground:** Wool `#faf8f4` flooded to bleed. See §5.4 on printing a warm white.

## 2.2 Side A — Arabic (RTL)

Set `dir="rtl"`, Tajawal throughout, no letter-spacing anywhere, Arabic punctuation only.

Top to bottom:
1. **Masthead** — the mark (18mm) with LUCENT beneath it, centred. The wordmark stays Latin.
2. **Headline** — `إدارة العقارات والإيجارات في الخليج.` Tajawal 200, large. `في الخليج` in Lumen.
3. **Lede** — the Arabic one-line description from §0.1.
4. **Three credo lines** — each with a small Ice petal glyph (one polygon from the mark) at the
   inline-start: العربية والإنجليزية سواء · بياناتك مِلكٌ لك وحدك · صُمم ليدوم عقودًا، لا فصولًا
5. **The product** — a flat drawing of the dashboard in Al Manara's teal and amber, RTL
   (rail on the **right**), with real Arabic data from §0.9. Roughly 45% of the page height.
6. **The white-label claim** — `لن يظهر اسمنا. سيظهر اسمك.` set large, on a Rime `#c8d9e6` panel
   at 27px radius.
7. **Price** — `0.650 ريال عماني لكل وحدة شهريًا` with the ten-month annual note beneath.
8. **Footer band** — Ink ground, Wool text: info@lucentsuite.com · +968 9232 9300 ·
   lucentsuite.com · مسقط، سلطنة عُمان · سجل تجاري رقم 1672065. Contact details in LTR isolates.

## 2.3 Side B — English (LTR)

The same structure mirrored to LTR, rail on the **left**, Jost + Inter, the English copy from
§0.6, and *for the Gulf* / *It says you.* permitted in Instrument Serif italic. The English
price line reads `0.650 OMR per unit, per month` with `Annual is the same price, charged on ten
months.` beneath.

Both sides must **register**: the footer band sits at the identical height on each side so the
sheet reads as one object when flipped.

---

# PART 3 — THE BUSINESS CARD

**Two sides. One side Arabic, one side English** — the same convention as the leaflet, so a card
handed either way up is complete.

## 3.1 Specification

- **Trim:** **90 × 50 mm** (the Gulf standard). If a client prefers 85 × 55 mm, produce that too.
- **Bleed:** 3 mm → artboard **96 × 56 mm** · **Safe area:** 4 mm inside trim
- **Corners:** square trim. (If rounded is ever specified, 3 mm radius — never more.)
- **Resolution:** 300 dpi → 1063 × 591 px trim, 1134 × 661 px with bleed
- **Output:** one PDF per side + PNG previews

## 3.2 Front — English (LTR)

Wool `#faf8f4` ground. Extremely sparse — this card's job is to look expensive.

- The **mark** at 11 mm, Ink, upper inline-start, with a very soft Comet bloom behind it.
- **LUCENT** wordmark beneath the mark, Jost 500, tracked 0.35em, Ink, ~7pt.
- A hairline Ice rule, 60% width, beneath.
- **Moha A. Allawati** — Jost 400, ~9.5pt, Ink.
- **Founder** — Inter 400, ~7.5pt, Ice.
- Bottom block, Inter 400 ~7pt, Ink at 80%, in an LTR isolate:
  `info@lucentsuite.com` · `+968 9232 9300` · `lucentsuite.com`
- Bottom edge, ~5.5pt, Ice: `Muscat, Sultanate of Oman`

## 3.3 Back — Arabic (RTL)

Night `#0f1a2b` ground — the flip is light-to-dark, which is the brand's own contrast.

- The **mark** at 11 mm in Wool, upper inline-start (i.e. the **right**), Comet bloom behind.
- **لوسنت** in Tajawal 500, ~9pt, Wool — the Arabic name, no tracking.
- Beneath, the tagline `القيمة الحقيقية تكمن فيما نسعى إلى إتقانه.` in Tajawal 200, ~7pt, Rime.
- **`[ARABIC NAME — TO BE SUPPLIED]`** — Tajawal 400, ~9.5pt, Wool.
  **مؤسِّس** — Tajawal 400, ~7pt, Ice.
  ⚠️ **Do not transliterate the founder's name into Arabic yourself.** "Allawati" and similar
  Gulf family names have a settled written form that a transliteration will get wrong, and this
  is going onto a printed card. Leave the placeholder visible in the artwork until the exact
  Arabic spelling is supplied, and flag it in `out/README.md` as the one blocking unknown.
- Contact block in Arabic layout with the Latin values in LTR isolates:
  `info@lucentsuite.com` · `+968 9232 9300` · `lucentsuite.com` · `مسقط، سلطنة عُمان`
- Optional, bottom inline-end: `سجل تجاري رقم 1672065` at ~5.5pt, Ice.

**Do not** put a QR code, a job-title stack, social icons, or more than one phone number on
either side. If a QR is later required, it goes on the Arabic side, bottom inline-end, 12 mm,
in Ink on a Wool patch.

---

# PART 4 — WHAT TO DELIVER

```
out/
  instagram/
    post-01-mark.png … post-09-invitation.png        (1080×1350)
    highlight-en-{platform,pricing,arabic,contact}.png   (1080×1920)
    highlight-ar-{platform,pricing,arabic,contact}.png
  leaflet/
    leaflet-side-a-arabic.pdf   leaflet-side-a-arabic.png
    leaflet-side-b-english.pdf  leaflet-side-b-english.png
  card/
    card-front-english.pdf  card-front-english.png
    card-back-arabic.pdf    card-back-arabic.png
  src/
    <one .html per asset, self-contained>
    build.mjs
```

Also write `out/README.md` listing every file, its exact pixel and millimetre dimensions, and
the fonts and colours used, so the printer can be briefed from it alone.

---

# PART 5 — TECHNICAL CONTRACT

## 5.1 How to build

One HTML file per asset. Inline all CSS. No frameworks, no Tailwind, no build step for the
pages themselves. A single `build.mjs` uses Playwright or Puppeteer to render each page.

```js
// social — exact pixel box, deviceScaleFactor 1
await page.setViewportSize({ width: 1080, height: 1350 })
await page.screenshot({ path: out, type: 'png' })

// print — mm box at 300 dpi, PDF with backgrounds on
await page.pdf({ width: '154mm', height: '216mm', printBackground: true, margin: 0 })
```

Wait for `document.fonts.ready` before every capture, or the Arabic will render in a fallback.

## 5.2 Print CSS

```css
@page { size: 154mm 216mm; margin: 0; }           /* leaflet incl. bleed */
@page { size: 96mm 56mm; margin: 0; }             /* card incl. bleed */
body  { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
```

Draw a **trim guide layer** in a `.guides` element (magenta hairlines at the trim edge, cyan at
the safe area) that is **`display:none` in the final render** but can be switched on with
`?guides=1` for proofing. Deliver both a guided proof PNG and a clean PDF for each print asset.

## 5.3 RTL correctness

- Set `dir="rtl"` and `lang="ar"` on the root of every Arabic page.
- Use **logical properties only** — `margin-inline-start`, `padding-inline-end`, `inset-inline`,
  `text-align: start`. Never `left`/`right` in a bilingual layout.
- Wrap every Latin run inside Arabic in `<span dir="ltr">` — phone numbers, `OMR` figures, the
  domain, LUCENT, email addresses.
- **Never mirror the mark** (it is symmetric) and never mirror a chart's numbers.
- Do not apply `letter-spacing` to any Arabic text node.

## 5.4 Printing notes to carry into `out/README.md`

- Deliver **RGB PDFs**; let the printer convert with a proper profile. The CMYK figures in §0.3
  are planning approximations only.
- **Wool `#faf8f4` is a warm off-white.** On press it prints as a very light tint, which can
  band across a large flat area. Two better options, in order: (a) print on an **uncoated warm
  white stock** and leave the ground unprinted, letting the paper be Wool — this is the
  preferred route and suits the brand exactly; or (b) flood it, and ask the printer to proof it.
- The Night ground `#0f1a2b` on the card back is a **large solid dark**. Specify a **rich black
  build** rather than 100% K alone, and expect the printer to recommend one for their press.
- Card stock: **350–400 gsm uncoated**, with a **soft-touch or matte** finish. No gloss — gloss
  contradicts the entire palette.
- Leaflet stock: **150–170 gsm uncoated**.

## 5.5 Self-check before you finish

Verify each, and state the result:

1. Every hex on every asset appears in the §0.3 table. No invented colours.
2. The **70/20/8/2** proportion holds — Lumen is a few small places, not a field.
3. The mark's **open centre** is intact on every instance, and the mark is never mirrored,
   recoloured into two tones, or redrawn.
4. Zero Arabic-Indic digits anywhere. Zero em/en dashes in Arabic. Zero exclamation marks.
5. No Arabic text carries `letter-spacing`, and no Arabic is set in italic.
6. Every money figure is `OMR 0,000.000` — three decimals, code not symbol.
7. Every print asset has 3 mm bleed and nothing important outside the safe area.
8. Every product mockup shows **Al Manara's teal and amber**, never Lucent blue — the
   white-label story fails otherwise.
9. All Arabic copy is verbatim from §0.6. Nothing was machine-translated.
10. Fonts loaded and `document.fonts.ready` awaited before every capture.
