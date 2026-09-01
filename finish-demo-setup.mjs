// ─── FOUNDER-RUN SCRIPT ──────────────────────────────────────────────────────
// Run from the repo root:   node <this file's path>
//
// Two jobs the assistant was not permitted to do on your behalf:
//  1. Give the four role-check accounts a dev password ("admin123", same as
//     Nasser's) so you can sign in as each and review their views:
//        sultan.al.farsi@almanara.om        (manager)
//        layla.al.riyami@almanara.om        (staff)
//        abdul.rahman.rahman@example.om     (tenant portal)
//        hamad.said.al.kindi@mail.om        (building-owner portal)
//     All four are DEV-ONLY credentials and on the pre-launch rotation list.
//  2. Finish the public demo persona (demo@lucent.om already exists in auth):
//     mirror it into public.users and grant the manager role in the demo org,
//     so the read-only /demo door shows the full dashboard.
// Idempotent: safe to run twice.
// ─────────────────────────────────────────────────────────────────────────────
import fs from "node:fs"

const env = Object.fromEntries(
  fs.readFileSync("apps/app/.env.local", "utf8").split(/\r?\n/)
    .filter(l => l.includes("=") && !l.startsWith("#"))
    .map(l => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()])
)
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL
const H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" }
const ORG = "a0dad925-6b12-531d-88b0-4b99bb6298fa" // al-manara

const users = await (await fetch(`${URL_}/auth/v1/admin/users?per_page=100`, { headers: H })).json()
const byEmail = Object.fromEntries((users.users ?? []).map(u => [u.email, u.id]))

// 1 ── dev passwords for the role-check accounts
for (const email of ["sultan.al.farsi@almanara.om", "layla.al.riyami@almanara.om",
                     "abdul.rahman.rahman@example.om", "hamad.said.al.kindi@mail.om"]) {
  const id = byEmail[email]
  if (!id) { console.log("missing auth user:", email); continue }
  const r = await fetch(`${URL_}/auth/v1/admin/users/${id}`, {
    method: "PUT", headers: H, body: JSON.stringify({ password: "admin123" })
  })
  console.log("password set:", email, r.ok ? "ok" : `FAILED ${r.status}`)
}

// 2 ── finish the demo persona
const demoId = byEmail["demo@lucent.om"]
if (!demoId) { console.log("demo@lucent.om missing from auth — unexpected"); process.exit(1) }
const sample = await (await fetch(`${URL_}/rest/v1/users?select=*&limit=1`, { headers: H })).json()
const cols = Object.keys(sample[0] ?? {})
const row = { id: demoId }
if (cols.includes("email")) row.email = "demo@lucent.om"
for (const [c, v] of [["full_name", "Demo Visitor"], ["name_en", "Demo Visitor"], ["name_ar", "زائر تجريبي"], ["org_id", ORG]])
  if (cols.includes(c)) row[c] = v
const u = await fetch(`${URL_}/rest/v1/users?on_conflict=id`, {
  method: "POST", headers: { ...H, Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify(row)
})
console.log("public.users mirror:", u.ok ? "ok" : `${u.status}: ${(await u.text()).slice(0, 200)}`)
const existing = await (await fetch(`${URL_}/rest/v1/user_product_roles?user_id=eq.${demoId}&select=id`, { headers: H })).json()
if (existing.length) console.log("demo role: already granted")
else {
  const r = await fetch(`${URL_}/rest/v1/user_product_roles`, {
    method: "POST", headers: { ...H, Prefer: "return=minimal" },
    body: JSON.stringify({ org_id: ORG, user_id: demoId, product: "property", role: "manager" })
  })
  console.log("demo role:", r.ok ? "manager granted" : `FAILED ${r.status}: ${(await r.text()).slice(0, 200)}`)
}
console.log("\ndone — demo door: http://al-manara.lvh.me:3001/demo")

// 3 ── fresh one-time portal sign-in links (no email is ever sent; each link
//      is single-use and expires in about an hour — run this script again for
//      new ones whenever you need them)
for (const [email, next] of [["abdul.rahman.rahman@example.om", "/portal"],
                             ["hamad.said.al.kindi@mail.om", "/owner"]]) {
  const r = await fetch(`${URL_}/auth/v1/admin/generate_link`, {
    method: "POST", headers: H, body: JSON.stringify({ type: "magiclink", email })
  })
  const j = await r.json()
  const hash = j.properties?.hashed_token
  if (hash) console.log(`\n${email}\n  http://al-manara.lvh.me:3001/auth/callback?token_hash=${hash}&type=magiclink&next=${next}`)
  else console.log(`link for ${email}: FAILED ${r.status}`)
}
