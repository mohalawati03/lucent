import { utcDay } from "./dates"
import { buildDemoBase, DEMO_SLUG } from "./demo"
import { addLeases } from "./leases"
import { addRentalExtras, addSalesBook, fillColumnDefaults } from "./market"
import { addOperations } from "./operations"
import { createRng } from "./rng"
import type { SeedWorld } from "./types"

export const DEFAULT_SEED = "lucent-property-demo-v1"

export type WorldOptions = {
  seed?: string
  /**
   * The day the world is generated around. Defaults to today so "expiring
   * within 60 days" and "vacant more than 30 days" stay true whenever the seed
   * is run; pin it to freeze a world byte for byte.
   */
  today?: Date | string
}

export const buildDemoWorld = (options: WorldOptions = {}): SeedWorld => {
  const rng = createRng(options.seed ?? DEFAULT_SEED)
  const today = utcDay(options.today ?? new Date())

  const ctx = buildDemoBase(rng, today)
  addLeases(ctx)
  addOperations(ctx)
  addRentalExtras(ctx)
  addSalesBook(ctx)
  fillColumnDefaults(ctx)

  return {
    label: "Al Manara Property Management",
    slugs: [DEMO_SLUG],
    orgIds: [ctx.orgId],
    authUsers: ctx.authUsers,
    rows: ctx.rows,
  }
}
