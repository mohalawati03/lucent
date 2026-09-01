-- ROLLBACK for 0040_portal_actor_attribution.sql
--
-- This is the EXACT definition that is deployed right now, read back from the
-- database before 0040 is applied (pg_get_functiondef, 2026-08-30). Run this
-- file to put stamp_actor_column() back the way it was.
--
-- The only difference from 0040 is the v_actor line: this one takes auth.uid()
-- raw, which is what breaks the landlord's share-statement button — a landlord
-- has no public.users row, and every column this trigger writes is a foreign
-- key into public.users. Keep this file until 0040 has been running long
-- enough that you no longer want the door.

CREATE OR REPLACE FUNCTION public.stamp_actor_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_column text := tg_argv[0];
  v_new    jsonb;
  v_sent   uuid;
  v_prev   uuid;
  v_actor  uuid := auth.uid();
begin
  if not app.attribution_is_client() then
    return new;
  end if;

  v_new  := to_jsonb(new);
  v_sent := nullif(v_new ->> v_column, '')::uuid;

  if tg_op = 'INSERT' then
    if v_sent is not null and v_sent is distinct from v_actor then
      raise exception '%.% is recorded from the session, not chosen by the caller',
        tg_table_name, v_column
        using errcode = 'insufficient_privilege';
    end if;
    return jsonb_populate_record(new, jsonb_build_object(v_column, v_actor));
  end if;

  v_prev := nullif(to_jsonb(old) ->> v_column, '')::uuid;
  if v_sent is distinct from v_prev then
    raise exception '%.% is recorded once, when the row is created',
      tg_table_name, v_column
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$function$;
