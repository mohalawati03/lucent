/* SCRATCH — delete before reporting. */
import { createTestDb } from "./src/migrations"

const db = await createTestDb()

const check = async (label: string, ddl: string) => {
  await db.exec(ddl)
  const rows = await db.query<{ relname: string; tbl: boolean; col: boolean }>(
    `select c.relname,
            has_table_privilege('authenticated', c.oid, 'select') as tbl,
            has_any_column_privilege('authenticated', c.oid, 'select') as col
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relkind in ('r','p','m','v','f')`
  )
  let raised: string | null = null
  try {
    await db.query("select public.assert_security_invariants()")
  } catch (e) {
    raised = (e as Error).message
  }
  console.log(`\n### ${label}\n`, JSON.stringify(rows.rows), "\nraised:", raised)
}

await check(
  "column-level grant on a table in app",
  `create table app.zz_shadow (id uuid primary key default gen_random_uuid(), org_id uuid not null, civil_id text);
   alter table app.zz_shadow enable row level security;
   alter table app.zz_shadow force row level security;
   create policy zz_shadow_select on app.zz_shadow for select to authenticated using (org_id = app.current_org_id());
   grant select (id, org_id, civil_id) on app.zz_shadow to authenticated;`
)
await db.exec("drop table app.zz_shadow")

await check(
  "table-wide grant on a table in app",
  `create table app.zz_shadow2 (id uuid primary key default gen_random_uuid(), org_id uuid not null);
   alter table app.zz_shadow2 enable row level security;
   alter table app.zz_shadow2 force row level security;
   create policy zz2 on app.zz_shadow2 for select to authenticated using (org_id = app.current_org_id());
   grant select on app.zz_shadow2 to authenticated;`
)
await db.exec("drop table app.zz_shadow2")

await check(
  "view in app, table-wide grant",
  `create view app.zz_v as select 1 as x;
   grant select on app.zz_v to authenticated;`
)
await db.exec("drop view app.zz_v")

await check(
  "view in app, column-level grant",
  `create view app.zz_v2 as select 1 as x, 2 as y;
   grant select (x) on app.zz_v2 to authenticated;`
)
await db.exec("drop view app.zz_v2")

await db.close()
console.log("\nPROBE DONE")
