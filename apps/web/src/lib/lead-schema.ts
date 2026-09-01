import { z } from "zod"

import { SYSTEM_INTEREST_KEYS } from "@/lib/products"

/**
 * Shared between the Server Action and the client form. Error messages are
 * KEYS into the contact.form.errors messages namespace — the client renders
 * them translated; the server never returns display text.
 */

/** Eastern Arabic (٠-٩) and Extended Arabic-Indic (۰-۹) digits → ASCII. */
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

export const leadSchema = z.object({
  name: z.string().trim().min(2, "name").max(100, "name"),
  organization: z.string().trim().min(2, "organization").max(150, "organization"),
  // normalize BEFORE the format check — the format check runs on the piped value
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "email")
    .max(320, "emailInvalid")
    .pipe(z.email("emailInvalid")),
  phone: z
    .string()
    .trim()
    .min(1, "phone")
    .transform(normalizeDigits)
    .refine((value) => {
      const digits = value.replace(/\D/g, "")
      return digits.length >= 7 && digits.length <= 15
    }, "phoneInvalid"),
  system: z.enum(SYSTEM_INTEREST_KEYS, { error: "system" }),
  message: z.string().trim().max(1000, "messageMax").optional().or(z.literal("")),
})

export type LeadInput = z.infer<typeof leadSchema>
