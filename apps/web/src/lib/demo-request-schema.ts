import { z } from "zod"

/**
 * The demo-request form (the Oct 2026 spec §10), shared by the Server Action
 * and the client form. Error messages are KEYS into bookDemo.form.errors —
 * the client renders them translated; the server never returns display text.
 *
 * Only a name and a phone/WhatsApp number are required: everything else helps
 * the first call, but none of it is worth losing a lead over.
 */

/** Eastern Arabic (٠-٩) and Extended Arabic-Indic (۰-۹) digits → ASCII. */
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))

export const DEMO_INTERESTS = ["rental", "sales", "both"] as const
export const DEMO_SYSTEMS = ["excel", "notebook", "software", "nothing"] as const

const optionalText = (max: number) =>
  z.string().trim().max(max, "tooLong").optional().or(z.literal(""))

export const demoRequestSchema = z.object({
  name: z.string().trim().min(2, "name").max(100, "name"),
  office: optionalText(150),
  phone: z
    .string()
    .trim()
    .min(1, "phone")
    .transform(normalizeDigits)
    .refine((value) => {
      const digits = value.replace(/\D/g, "")
      return digits.length >= 7 && digits.length <= 15
    }, "phoneInvalid"),
  area: optionalText(120),
  units: z
    .string()
    .trim()
    .transform(normalizeDigits)
    .refine((value) => value === "" || /^\d{1,6}$/.test(value.replace(/[,\s]/g, "")), "units")
    .optional()
    .or(z.literal("")),
  interest: z.enum(DEMO_INTERESTS).optional().or(z.literal("")),
  system: z.enum(DEMO_SYSTEMS).optional().or(z.literal("")),
  message: optionalText(1000),
})

export type DemoRequestInput = z.infer<typeof demoRequestSchema>
