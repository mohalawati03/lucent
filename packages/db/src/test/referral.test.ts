import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Step 12, §8.17 — the quiet day-90 referral / NPS prompt (0025).
 *
 * The response is the one user's own feedback to Lucent, so the whole surface is
 * own-row:
 *
 *   · a user reads and writes ONLY their own responses, in their own org;
 *   · a colleague, a manager and another office all read nothing;
 *   · eligibility is org-age >= 90 days AND no response from this user in the
 *     last 365 days — once a year, at most, and only after the office is real;
 *   · the three score branches (9–10 promoter → would_reference, 7–8 → plain
 *     thanks, 0–6 detractor → feedback) each store what §8.17 says and no more.
 *
 * The seed org is created at now(), so the day-90 path cannot be exercised as
 * seeded. Each eligibility test therefore BACKDATES organizations.created_at
 * under service_role to model an office that has been running long enough, and
 * the world seeds one promoter response per org's OWNER — which is exactly what
 * makes that owner ineligible-for-a-year, the other half of the rule.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const ownerA = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const ownerB = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })

/** Set org A's age so the 90-day gate reads one way or the other. */
const setOrgAge = (orgId: string, daysOld: number) =>
  asRole(world.db, { role: "service_role" }, (tx) =>
    tx.query(
      "update public.organizations set created_at = now() - ($1 || ' days')::interval where id = $2",
      [String(daysOld), orgId]
    )
  )

const eligible = (actor: Parameters<typeof asRole>[1]) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ ok: boolean }>("select public.nps_prompt_eligible() as ok")
  ).then((r) => r[0].ok)

/** The office session's own submit: insert a row addressed to itself. */
const submitScore = (
  actor: { userId: string; email: string },
  orgId: string,
  score: number
) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.nps_responses (org_id, user_id, score, answered_at)
       values ($1, $2, $3, now()) returning id`,
      [orgId, actor.userId, score]
    )
  ).then((r) => r[0].id)

// ── the once-a-year, day-90 gate ─────────────────────────────────────────────

describe("eligibility: org age >= 90 days AND no response in 365 days", () => {
  it("is not eligible while the office is younger than 90 days", async () => {
    await setOrgAge(world.a.id, 30)
    // The manager has no seeded response, so only the age gate can fail here.
    expect(await eligible(managerA())).toBe(false)
  })

  it("becomes eligible once the office is 90+ days old and the user has never answered", async () => {
    await setOrgAge(world.a.id, 100)
    expect(await eligible(managerA())).toBe(true)
    // Staff too: any office member may be asked, keyed on their own auth.uid().
    expect(await eligible(staffA())).toBe(true)
  })

  it("is not eligible for a user who answered within the last year", async () => {
    await setOrgAge(world.a.id, 100)
    // The owner carries the seeded promoter response (created now), so despite
    // the office now being old enough, they are inside the 365-day window.
    expect(await eligible(ownerA())).toBe(false)
  })

  it("answers only about the caller, never about whoever else is in the org", async () => {
    await setOrgAge(world.a.id, 100)
    // The owner is inside their year; the manager, in the same old-enough org,
    // is not. Same org, different answer — the gate reads auth.uid(), not the org.
    expect(await eligible(ownerA())).toBe(false)
    expect(await eligible(managerA())).toBe(true)
  })

  it("closes again for a year the moment the user responds", async () => {
    await setOrgAge(world.a.id, 100)
    expect(await eligible(staffA())).toBe(true)
    await submitScore(staffA(), world.a.id, 8)
    expect(await eligible(staffA())).toBe(false)
  })

  it("a response older than a year does not keep the prompt shut", async () => {
    await setOrgAge(world.a.id, 400)
    const managerC = () => ({ userId: world.readOnly.manager.authId, email: world.readOnly.manager.email })
    await setOrgAge(world.readOnly.id, 400)
    // Give this manager a response dated 400 days ago, then confirm it no longer
    // counts against a fresh once-a-year window.
    const id = await submitScore(managerC(), world.readOnly.id, 5)
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("update public.nps_responses set created_at = now() - interval '400 days' where id = $1", [id])
    )
    expect(await eligible(managerC())).toBe(true)
  })
})

// ── the three score branches store exactly what §8.17 says ───────────────────

describe("score branches store the right follow-up and nothing else", () => {
  it("9–10 promoter: score, then would_reference on the same row", async () => {
    const id = await submitScore(managerA(), world.a.id, 10)
    await asRole(world.db, managerA(), (tx) =>
      tx.query(
        "update public.nps_responses set would_reference = true, answered_at = now() where id = $1",
        [id]
      )
    )
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ score: number; would_reference: boolean | null; feedback: string | null }>(
        "select score, would_reference, feedback from public.nps_responses where id = $1",
        [id]
      )
    )
    expect(Number(row.score)).toBe(10)
    expect(row.would_reference).toBe(true)
    expect(row.feedback).toBeNull()
  })

  it("7–8 passive: a score and a plain thanks, no follow-up captured", async () => {
    const id = await submitScore(staffA(), world.a.id, 7)
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ score: number; would_reference: boolean | null; feedback: string | null }>(
        "select score, would_reference, feedback from public.nps_responses where id = $1",
        [id]
      )
    )
    expect(Number(row.score)).toBe(7)
    expect(row.would_reference).toBeNull()
    expect(row.feedback).toBeNull()
  })

  it("0–6 detractor: score plus the feedback note, and no reference ask", async () => {
    const id = await submitScore(managerA(), world.a.id, 3)
    await asRole(world.db, managerA(), (tx) =>
      tx.query(
        "update public.nps_responses set feedback = $2, answered_at = now() where id = $1",
        [id, "The cheque reminders fire too late."]
      )
    )
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ score: number; would_reference: boolean | null; feedback: string | null }>(
        "select score, would_reference, feedback from public.nps_responses where id = $1",
        [id]
      )
    )
    expect(Number(row.score)).toBe(3)
    expect(row.would_reference).toBeNull()
    expect(row.feedback).toBe("The cheque reminders fire too late.")
  })

  it("a quiet dismissal is a row with no score and a dismissed_at stamp", async () => {
    const [row] = await asRole(world.db, staffA(), (tx) =>
      tx.query<{ id: string; score: number | null; dismissed_at: string | null }>(
        `insert into public.nps_responses (org_id, user_id, dismissed_at)
         values ($1, $2, now())
         returning id, score, dismissed_at`,
        [world.a.id, world.a.staff.authId]
      )
    )
    expect(row.score).toBeNull()
    expect(row.dismissed_at).not.toBeNull()
    // And a dismissal closes the year exactly like an answer does.
    await setOrgAge(world.a.id, 100)
    expect(await eligible({ userId: world.a.staff.authId, email: world.a.staff.email })).toBe(false)
  })

  it("refuses a score outside 0–10 at the check constraint", async () => {
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.nps_responses (org_id, user_id, score)
       values ($1, $2, 11)`,
      [world.a.id, world.a.manager.authId]
    )
    expect(message).toMatch(/check|constraint|violat/i)
  })
})

// ── own-row: nobody reads or writes anybody else's response ───────────────────

describe("a response is private to the one user who gave it", () => {
  it("a colleague in the same office cannot read your response", async () => {
    const id = await submitScore(managerA(), world.a.id, 9)
    // Staff, same org, reads their own rows only — never the manager's.
    const rows = await asRole(world.db, staffA(), (tx) =>
      tx.query("select id from public.nps_responses where id = $1", [id])
    )
    expect(rows).toHaveLength(0)
  })

  it("the owner cannot read a colleague's response either — there is no ladder here", async () => {
    const id = await submitScore(managerA(), world.a.id, 2)
    const rows = await asRole(world.db, ownerA(), (tx) =>
      tx.query("select id from public.nps_responses where id = $1", [id])
    )
    expect(rows).toHaveLength(0)
  })

  it("a user cannot address a response to a colleague", async () => {
    // user_id must be auth.uid(): a manager writing a row as the staff member is
    // refused by the insert policy's with-check.
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.nps_responses (org_id, user_id, score)
       values ($1, $2, 0)`,
      [world.a.id, world.a.staff.authId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("a user cannot rewrite a colleague's response", async () => {
    const id = await submitScore(managerA(), world.a.id, 4)
    // Staff aiming an update at the manager's row updates nothing: the row is
    // invisible to them, so the update matches zero rows rather than raising.
    const updated = await asRole(world.db, staffA(), (tx) =>
      tx.query("update public.nps_responses set score = 10 where id = $1 returning id", [id])
    )
    expect(updated).toHaveLength(0)
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ score: number }>("select score from public.nps_responses where id = $1", [id])
    )
    expect(Number(row.score)).toBe(4)
  })
})

// ── cross-org: another office's responses are invisible and unwritable ────────

describe("responses never cross the org boundary", () => {
  it("org B's owner reads none of org A's responses", async () => {
    await submitScore(managerA(), world.a.id, 9)
    const rows = await asRole(world.db, ownerB(), (tx) =>
      tx.query("select id from public.nps_responses where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)
  })

  it("org B cannot plant a response stamped with org A's id", async () => {
    // org_id must be app.current_org_id(): B's manager stamping A's org is
    // refused by the insert with-check.
    const message = await expectDenied(
      world.db,
      managerB(),
      `insert into public.nps_responses (org_id, user_id, score)
       values ($1, $2, 0)`,
      [world.a.id, world.b.manager.authId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("org B's manager, unfiltered, still reads only their own org's rows", async () => {
    const rows = await asRole(world.db, managerB(), (tx) =>
      tx.query<{ org_id: string }>("select org_id from public.nps_responses")
    )
    expect(rows.filter((r) => r.org_id !== world.b.id)).toHaveLength(0)
  })
})

// ── anon reaches nothing ─────────────────────────────────────────────────────

describe("anon", () => {
  it("cannot read the table", async () => {
    const message = await expectDenied(
      world.db,
      { role: "anon" },
      "select * from public.nps_responses"
    )
    expect(message).toMatch(/permission denied/i)
  })

  it("cannot call the eligibility helper", async () => {
    const message = await expectDenied(
      world.db,
      { role: "anon" },
      "select public.nps_prompt_eligible()"
    )
    expect(message).toMatch(/permission denied/i)
  })
})
