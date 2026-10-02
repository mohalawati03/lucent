/**
 * Single source of truth for company identity used by the footer, contact
 * page, and legal documents. Placeholders in [BRACKETS] must be filled by
 * the founder before the site is submitted to Tap Payments review.
 */
export const company = {
  displayName: "Lucent",
  /* the entity line the Oct 2026 spec puts on every policy page:
     "Lucent — SPC · CR 1672065" (a sole-proprietor company, ش.ش.و) */
  legalName: "Lucent SPC",
  /** Arabic legal name — interpolated into the Arabic legal documents. */
  legalNameAr: "لوسنت ش.ش.و",
  crNumber: "1672065",
  address: "Bousher, Muscat, Sultanate of Oman",
  /** Arabic registered address — used in Arabic legal prose and /ar contact. */
  addressAr: "بوشر، مسقط، سلطنة عُمان",
  city: "Muscat, Sultanate of Oman",
  cityAr: "مسقط، سلطنة عُمان",
  email: "info@lucentsuite.com",
  domain: "https://lucentsuite.com",
  /** ISO date the legal documents take effect, e.g. "2026-08-01" */
  effectiveDate: "2026-08-15",
} as const
