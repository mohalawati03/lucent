import { z } from "zod"

/**
 * The maintenance module's shapes, shared by the client forms and the server
 * actions (§14 rule 5). Two writes reach the office side: creating a request
 * (staff raising a fault for a unit, tenant or not), and updating the workflow
 * (assign a vendor, move the status, price it, bill it, close it). cost is
 * entered in OMR and turned into integer baisa by the action with omrToBaisa
 * (§7), never stored as the typed string. org_id and the actor come from the
 * session (§15).
 */

export const maintenanceStatuses = [
  "open",
  "assigned",
  "in_progress",
  "resolved",
  "closed",
] as const

export const maintenancePriorities = ["low", "normal", "urgent"] as const

export const maintenanceBillableTo = ["owner", "tenant", "office"] as const

export type MaintenanceStatus = (typeof maintenanceStatuses)[number]
export type MaintenancePriority = (typeof maintenancePriorities)[number]
export type MaintenanceBillableTo = (typeof maintenanceBillableTo)[number]

/** The three statuses the dashboard counts as "open" (0015). The list default
 *  and the ?status=active param resolve to exactly this set, so the queue row
 *  opens the counted rows and nothing else. */
export const ACTIVE_STATUSES: readonly MaintenanceStatus[] = [
  "open",
  "assigned",
  "in_progress",
]

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()

/** Raising a request from the office (§8.8): a unit is required, a tenant is
 *  not — a fault can be reported on a vacant unit with no tenant to raise it. */
export const createSchema = z.object({
  unit_id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  description: trimmedOptional(2000),
  category: trimmedOptional(100),
  priority: z.enum(maintenancePriorities),
})

export type CreateInput = z.infer<typeof createSchema>
export type CreateFieldErrors = Partial<Record<keyof CreateInput, string>>

/** The office workflow update: vendor and phone, an optional internal owner
 *  (assigned_to), the status, the price and who it is billed to, and a
 *  resolution note. Every field is optional so a partial step (assign now, price
 *  later) is a valid save. cost is an OMR string, shape-checked here and
 *  converted in the action. */
export const workflowSchema = z.object({
  status: z.enum(maintenanceStatuses),
  vendor_name: trimmedOptional(200),
  vendor_phone: trimmedOptional(40),
  assigned_to: z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional()
    .refine((value) => value == null || z.string().uuid().safeParse(value).success, {
      message: "invalid",
    }),
  billable_to: z.enum(maintenanceBillableTo),
  cost_omr: z
    .string()
    .trim()
    .transform((value) => (value === "" ? "0" : value))
    .refine((value) => {
      const cleaned = value.replace(/[,\s]/g, "")
      const n = Number(cleaned)
      return Number.isFinite(n) && n >= 0
    }, { message: "invalid" }),
  resolution_note: trimmedOptional(2000),
})

export type WorkflowInput = z.infer<typeof workflowSchema>
export type WorkflowFieldErrors = Partial<Record<keyof WorkflowInput, string>>
