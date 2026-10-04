/**
 * The guided-chat question tree — CONTENT LIVES IN THE MESSAGES FILES, this
 * file is only the SHAPE of the conversation. Every id below maps to a pair
 * of strings in messages/{en,ar}.json:
 *
 *   chat.tree.<id>.q — the question chip (and the visitor's echoed bubble)
 *   chat.tree.<id>.a — the bot's answer
 *
 * To edit wording, edit the messages files. To restructure the conversation
 * (add a question, re-route a follow-up), edit this file: add the id to
 * CHAT_IDS, give it a node in CHAT_TREE, and reference it from another
 * node's `next` (or from ROOT_CHIPS to surface it as a top-level topic).
 * TypeScript checks every reference against CHAT_IDS, so a typo'd id fails
 * the build instead of rendering a dead chip.
 *
 * ── Round 15: WIDTH BECAME DEPTH ────────────────────────────────────────
 * The tree used to greet a visitor with ELEVEN top-level topics, which is
 * not a conversation, it is a menu — and a menu is exactly what somebody
 * opening a chat bubble was trying to avoid. The founder's cure, and the
 * rule this file now keeps: no rail ever shows more than FIVE chips, and
 * the richness (still 60 answers) is carried by depth instead of breadth.
 *
 *   about    — what it is, who it suits, why offices move, is it live
 *   pricing  — the two plans and the five questions that follow them
 *   platform — setting up, what it holds, portals, languages, security
 *   talk     — WhatsApp, reply times, and booking a walkthrough
 *
 * Four doors, each opening onto 3-5 sub-questions, most of those opening
 * onto a further level. Cross-links between branches are deliberate: a
 * visitor reading about cheques is offered receipts and the tenant portal,
 * not shuffled back to the top.
 *
 * The WhatsApp quick action is PERMANENT in the chip rail (widget.tsx), so
 * every answer already offers a way out to a human without the tree having
 * to spend a chip on it.
 */

/** Every question id in the tree. The single source of truth for ids. */
export const CHAT_IDS = [
  /* ── Root: the only four topics a visitor is greeted with ─────────── */
  "about",
  "pricing",
  "platform",
  "talk",

  /* ── 1. About Lucent ──────────────────────────────────────────────── */
  "whatIs",
  "whatIsDifferent",
  "whatIsLive",
  "whoFor",
  "whoForSize",
  "whoForRoles",
  "whySwitch",
  "switchExcel",
  "switchOther",
  "switchTechnical",

  /* ── 2. Pricing and plans ─────────────────────────────────────────── */
  "pricingPlans",
  "pricingTrial",
  "pricingCycle",
  "pricingLimits",
  "pricingRefund",
  "pricingPay",
  "pricingExtras",

  /* ── 3a. Using the platform: setting up ─────────────────────────────
     `startImport` is the FREE MIGRATION answer: we take the office's
     spreadsheets or paper ledgers and do the move ourselves, at no
     charge. It kept its id rather than gaining a twin because a second
     near-identical chip ("can you take our Excel sheets?" beside "can you
     move our records?") would have pushed this rail past the five-chip
     cap and asked the visitor to tell two doors apart that open on the
     same room. Four branches already route into it: whySwitch's two
     objections, onboarding, and the hidden-costs question under pricing. */
  "start",
  "startSignUp",
  "startOnboarding",
  "startImport",
  "startSetupTime",
  "startTraining",

  /* ── 3b. Using the platform: what it holds ────────────────────────── */
  "platformAreas",
  "platformUnits",
  "platformTenants",
  "platformRent",
  "platformCheques",
  "platformReceipts",
  "platformMore",
  "platformMaintenance",
  "platformExpenses",
  "platformReports",
  "platformDocuments",
  "brand",
  "brandLogo",
  "brandColours",
  "brandDomain",

  /* ── 3c. Using the platform: the two portals ──────────────────────── */
  "portals",
  "portalsTenant",
  "portalsOwner",
  "portalsAccess",

  /* ── 3d. Using the platform: Arabic and English ───────────────────── */
  "language",
  "languageSwitch",
  "languageRtl",
  "languageDocs",

  /* ── 3e. Using the platform: security and data ────────────────────── */
  "security",
  "security2fa",
  "securityRoles",
  "securityBackups",
  "securityData",
  "securityExport",
  "securityRetention",

  /* ── 4. Talk to us ────────────────────────────────────────────────── */
  "talkWhatsapp",
  "talkResponse",
  "talkWalkthrough",
  "talkHours",
] as const

export type ChatNodeId = (typeof CHAT_IDS)[number]

export interface ChatNode {
  /**
   * Follow-up chips offered after this answer. Omitted or empty means the
   * conversation reopens onto the root topics — no branch ever dead-ends.
   *
   * Keep this to FIVE entries at the very most. The rail is 380px wide and
   * a sixth chip turns an answer back into a menu, which is the thing
   * round 15 was written to end.
   */
  next?: readonly ChatNodeId[]
}

/**
 * The four doors. Deliberately broad and deliberately few: a visitor should
 * be able to read the whole opening rail in one glance, not scan it.
 */
export const ROOT_CHIPS: readonly ChatNodeId[] = [
  "about",
  "pricing",
  "platform",
  "talk",
]

export const CHAT_TREE: Record<ChatNodeId, ChatNode> = {
  /* ── 1. About Lucent ──────────────────────────────────────────────── */
  about: { next: ["whatIs", "whoFor", "whySwitch", "whatIsLive"] },
  whatIs: { next: ["whatIsDifferent", "whoFor", "platformAreas"] },
  whatIsDifferent: { next: ["brand", "language", "pricing"] },
  whatIsLive: { next: ["start", "talkWalkthrough", "whySwitch"] },

  whoFor: { next: ["whoForSize", "whoForRoles", "platformAreas"] },
  whoForSize: { next: ["pricingPlans", "startSetupTime"] },
  whoForRoles: { next: ["securityRoles", "portals"] },

  /* the objections live UNDER "why offices switch" rather than in a
     top-level "we are not sure yet" topic — a doubt is a reason to look,
     not a category of its own */
  whySwitch: {
    next: ["switchExcel", "switchOther", "switchTechnical", "talkWalkthrough"],
  },
  switchExcel: { next: ["startImport", "platformReports"] },
  switchOther: { next: ["startImport", "securityExport"] },
  switchTechnical: { next: ["startTraining", "language"] },

  /* ── 2. Pricing and plans ─────────────────────────────────────────── */
  pricing: {
    next: [
      "pricingPlans",
      "pricingTrial",
      "pricingCycle",
      "pricingLimits",
      "pricingRefund",
    ],
  },
  pricingPlans: { next: ["pricingCycle", "pricingTrial"] },
  /* the free week answers "can we try it?", and the move of their records
     is the next thing an office asks before trying */
  pricingTrial: { next: ["startImport", "pricingPlans"] },
  pricingCycle: { next: ["pricingRefund", "pricingPay"] },
  pricingLimits: { next: ["pricingExtras", "pricingPlans"] },
  pricingRefund: { next: ["pricingPay", "talkWalkthrough"] },
  pricingPay: { next: ["pricingExtras", "pricingRefund"] },
  /* "are there hidden costs?" is the exact moment a visitor is bracing for
     a migration fee, so the free-migration answer is the first chip offered
     back rather than something they have to go hunting for under setup */
  pricingExtras: { next: ["startImport", "whoForRoles", "start"] },

  /* ── 3. Using the platform ────────────────────────────────────────── */
  platform: {
    next: ["start", "platformAreas", "portals", "language", "security"],
  },

  start: {
    next: [
      "startSignUp",
      "startOnboarding",
      "startImport",
      "startSetupTime",
      "startTraining",
    ],
  },
  startSignUp: { next: ["startOnboarding", "pricingPay"] },
  startOnboarding: { next: ["startImport", "startTraining"] },
  startImport: { next: ["startSetupTime", "switchExcel"] },
  startSetupTime: { next: ["startTraining", "startOnboarding"] },
  startTraining: { next: ["switchTechnical", "talk"] },

  platformAreas: {
    next: [
      "platformUnits",
      "platformTenants",
      "platformRent",
      "platformMore",
      "brand",
    ],
  },
  platformUnits: { next: ["platformTenants", "platformDocuments"] },
  platformTenants: { next: ["platformRent", "platformDocuments"] },
  platformRent: { next: ["platformCheques", "platformReceipts"] },
  platformCheques: { next: ["platformReceipts", "platformReports"] },
  platformReceipts: { next: ["portalsTenant", "platformReports"] },
  platformMore: {
    next: [
      "platformMaintenance",
      "platformExpenses",
      "platformReports",
      "platformDocuments",
    ],
  },
  platformMaintenance: { next: ["portalsTenant", "platformExpenses"] },
  platformExpenses: { next: ["platformReports", "portalsOwner"] },
  platformReports: { next: ["portalsOwner", "languageDocs"] },
  platformDocuments: { next: ["platformUnits", "security"] },

  brand: { next: ["brandLogo", "brandColours", "brandDomain"] },
  brandLogo: { next: ["brandColours", "brandDomain"] },
  brandColours: { next: ["brandDomain", "portals"] },
  brandDomain: { next: ["portalsAccess", "start"] },

  portals: { next: ["portalsTenant", "portalsOwner", "portalsAccess"] },
  portalsTenant: { next: ["portalsOwner", "portalsAccess"] },
  portalsOwner: { next: ["platformReports", "portalsAccess"] },
  portalsAccess: { next: ["brandDomain", "securityRoles"] },

  language: { next: ["languageSwitch", "languageRtl", "languageDocs"] },
  languageSwitch: { next: ["languageRtl", "languageDocs"] },
  languageRtl: { next: ["languageDocs", "platformAreas"] },
  languageDocs: { next: ["platformReports", "portals"] },

  security: {
    next: ["security2fa", "securityRoles", "securityBackups", "securityData"],
  },
  security2fa: { next: ["securityRoles", "securityBackups"] },
  securityRoles: { next: ["security2fa", "securityData"] },
  securityBackups: { next: ["securityData", "securityExport"] },
  securityData: { next: ["securityExport", "securityRetention"] },
  securityExport: { next: ["securityRetention", "switchOther"] },
  securityRetention: { next: ["pricingRefund", "talk"] },

  /* ── 4. Talk to us ────────────────────────────────────────────────── */
  talk: {
    next: ["talkWhatsapp", "talkResponse", "talkWalkthrough", "talkHours"],
  },
  talkWhatsapp: { next: ["talkResponse", "talkWalkthrough"] },
  talkResponse: { next: ["talkHours", "talkWalkthrough"] },
  talkWalkthrough: { next: ["start", "pricingRefund"] },
  talkHours: { next: ["talkResponse", "talkWhatsapp"] },
}
