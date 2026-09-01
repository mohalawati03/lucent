-- 0012_cheque_management_rpcs.sql
--
-- Step 4 (cheque management, §8.2). Two client-callable RPCs that give the
-- management surface its two hardest guarantees, both in ONE transaction under
-- the caller's own session so RLS, the cheque numbering uniqueness and the
-- per-row audit trigger (0006) all apply exactly as they would to a hand-written
-- statement. Neither uses the service role. This is the same shape 0009/0011
-- established for insert_contract_schedule.
--
-- 1. public.transition_cheques(ids, to, expected, reason)
--    Bulk status transitions in a single round trip (§8.2 "select 20 cheques and
--    mark all deposited"; §13 budget "bulk action, 50 cheques" in 800ms). It
--    moves every id whose current status is one of `expected` to `to`, stamps the
--    timestamp that state implies (deposited_at / cleared_at / bounced_at), and
--    RETURNS one row per input id classified `updated` / `skipped` / `not_found`
--    so the caller can tell the office which cheques landed and which it refused,
--    and why, rather than silently mangling a cheque that was not in a depositable
--    state. `expected = null` means "any live status" and is used only by the Undo
--    path, which restores each cheque to the status it held before the action.
--    Serves bulk deposit / cancel / mark-returned and every single-cheque button.
--
-- 2. public.replace_cheque(original, number, due, amount, bank, account, reason)
--    The bounce/replace flow (§8.2 "record reason, link the replacement cheque,
--    preserve full history and the chain of replacements"). Atomically: inserts
--    the office-supplied replacement cheque (status pending), flips the original
--    to `replaced` with its bounce evidence preserved (bounced_at / bounce_reason
--    are never cleared), links original.replaced_by_cheque_id at the replacement,
--    and repoints the rent_charge the original covered at the replacement. A
--    bounced cheque plus its image is legal evidence in Oman (§8.2), so this is
--    all status transitions and a new row, never a delete: the whole chain of
--    replacements survives and a cheque bounced twice shows its full history by
--    walking replaced_by_cheque_id. Either all four writes land or none do.
--
-- Both functions are SECURITY INVOKER on purpose (every child write is still
-- subject to the caller's RLS WITH CHECK: org scope, can_write_product, the
-- parent_in_current_org checks, and the read-only-org write lock), live in public
-- (client-callable, not app), and have execute revoked from public then granted
-- to authenticated and service_role. No table-wide write grant is added.
--
-- STORAGE: this migration adds NO storage bucket. Cheque image capture (§8.2,
-- §15) is a separate step-4 deliverable and owns the private `cheque-images`
-- bucket and its org-scoped storage.objects RLS in migration 0013. This file
-- (0012) and 0013 are independent: 0012 adds functions in public, 0013 adds a
-- bucket and storage.objects policies, and neither reads the other's objects.
-- Lexical apply order is 0012 (rpcs) then 0013 (storage); either order is safe.
--
-- Must go to live: the running app's step-4 surface calls both RPCs.

-- ── bulk / single status transition, with per-id reporting ──────────────────

-- p_to and p_expected are text, not the enum, so the Data API resolves the call
-- without needing an explicit ::public.cheque_status cast at the call site
-- (PostgREST passes JSON strings and cannot implicitly cast text[] to an enum
-- array). They are cast to the enum inside; an invalid value raises rather than
-- silently doing nothing. from_status is returned as text for the same reason.
drop function if exists public.transition_cheques(uuid[], public.cheque_status, public.cheque_status[], text);

create or replace function public.transition_cheques(
  p_ids      uuid[],
  p_to       text,
  p_expected text[],
  p_reason   text default null
) returns table (id uuid, outcome text, from_status text)
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_to public.cheque_status := p_to::public.cheque_status;
begin
  return query
  with input as (
    -- dedupe: an id sent twice is one cheque, reported once
    select distinct u.id from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id)
  ),
  -- What the caller can see. A cheque in another office, soft-deleted, or one
  -- this manager cannot read simply is not here, and its id falls through to
  -- `not_found` below rather than being touched.
  seen as (
    select c.id, c.status, c.org_id, c.contract_id, c.replaced_by_cheque_id
    from public.cheques c
    join input i on i.id = c.id
    where c.deleted_at is null
  ),
  -- Only rows the status filter admits AND that the UPDATE's WITH CHECK will pass
  -- (the manager policy re-checks parent_in_current_org for the contract and any
  -- replaced_by cheque). Mirroring those predicates here means a single orphaned
  -- cheque, e.g. one whose contract was soft-deleted, is reported as skipped
  -- rather than raising a WITH CHECK violation that aborts the whole batch UPDATE
  -- and deposits nothing. So a batch of fifty still lands its forty-six good ones.
  eligible as (
    select s.id from seen s
    where (p_expected is null or s.status::text = any (p_expected))
      and exists (
        select 1 from public.contracts co
         where co.id = s.contract_id and co.org_id = s.org_id and co.deleted_at is null
      )
      and (
        s.replaced_by_cheque_id is null
        or exists (
          select 1 from public.cheques rc
           where rc.id = s.replaced_by_cheque_id and rc.org_id = s.org_id and rc.deleted_at is null
        )
      )
  ),
  -- Each target status leaves a CONSISTENT timestamp set, so a cheque never
  -- carries evidence of a state it is not in (a returned or cancelled cheque
  -- keeping a stale deposited_at reads as though it had been banked). The rule
  -- per column: a timestamp is stamped when its own state is entered, kept when
  -- the target is a LATER state that presupposes it (deposited_at survives
  -- 'cleared' and 'bounced'; the money really was banked), and cleared to null
  -- for every other target. 'replaced' is set only by replace_cheque(), which
  -- preserves the bounce evidence, so it falls to the else branch and keeps
  -- whatever it was handed.
  moved as (
    update public.cheques c
       set status = v_to,
           deposited_at = case
             when v_to = 'deposited'                                then now()
             when v_to in ('pending', 'returned', 'cancelled')      then null
             else c.deposited_at end,        -- 'cleared'/'bounced'/'replaced' keep it
           cleared_at = case
             when v_to = 'cleared'                                                then now()
             when v_to in ('pending', 'deposited', 'bounced', 'returned', 'cancelled') then null
             else c.cleared_at end,          -- 'replaced' keeps it
           bounced_at = case
             when v_to = 'bounced'                                                then now()
             when v_to in ('pending', 'deposited', 'cleared', 'returned', 'cancelled') then null
             else c.bounced_at end,          -- 'replaced' keeps it
           bounce_reason = case
             when v_to = 'bounced'                                                then coalesce(p_reason, c.bounce_reason)
             when v_to in ('pending', 'deposited', 'cleared', 'returned', 'cancelled') then null
             else c.bounce_reason end        -- 'replaced' keeps it
      from eligible e
     where c.id = e.id
       and c.deleted_at is null
    returning c.id
  )
  select i.id,
         case
           when m.id is not null then 'updated'
           when s.id is not null then 'skipped'
           else 'not_found'
         end as outcome,
         s.status::text as from_status
    from input i
    left join seen s  on s.id = i.id
    left join moved m on m.id = i.id;
end
$fn$;

revoke all on function
  public.transition_cheques(uuid[], text, text[], text)
  from public;
grant execute on function
  public.transition_cheques(uuid[], text, text[], text)
  to authenticated, service_role;

-- ── bounce / replace, atomic, chain-preserving ──────────────────────────────

create or replace function public.replace_cheque(
  p_original_id   uuid,
  p_cheque_number text,
  p_due_date      date,
  p_amount_baisa  bigint,
  p_bank_name     text default null,
  p_account_name  text default null,
  p_reason        text default null
) returns uuid
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_org_id      uuid;
  v_contract_id uuid;
  v_status      public.cheque_status;
  v_new_id      uuid := gen_random_uuid();
begin
  -- The original, resolved against WHO IS ASKING (org_id restated as
  -- app.current_org_id()); a cheque in another office, soft-deleted, or already
  -- replaced returns no row and the replacement is refused rather than written.
  select org_id, contract_id, status
    into v_org_id, v_contract_id, v_status
    from public.cheques
   where id = p_original_id
     and org_id = app.current_org_id()
     and deleted_at is null
     and replaced_by_cheque_id is null;

  if v_org_id is null then
    raise exception 'cheque % is not available to replace', p_original_id
      using errcode = 'check_violation';
  end if;

  -- Only a cheque that could still have failed can be replaced. cleared money
  -- has no replacement; returned/cancelled are terminal (§8.2 lifecycle).
  if v_status not in ('pending', 'deposited', 'bounced') then
    raise exception 'cheque % in status % cannot be replaced', p_original_id, v_status
      using errcode = 'check_violation';
  end if;

  -- Replacement first, so the row exists before the original points at it: the
  -- manager UPDATE WITH CHECK runs parent_in_current_org('cheque', new_id).
  insert into public.cheques (
    id, org_id, contract_id, cheque_number, bank_name, account_name,
    amount_baisa, due_date, status
  )
  values (
    v_new_id, v_org_id, v_contract_id, p_cheque_number,
    nullif(p_bank_name, ''), nullif(p_account_name, ''),
    p_amount_baisa, p_due_date, 'pending'
  );

  -- The original flips to `replaced` and points forward. Its bounce evidence is
  -- preserved (never cleared): if the reason arrives now (a bounce recorded and
  -- replaced in one act) it is stamped; if the cheque was already bounced its
  -- existing reason and timestamp stand.
  update public.cheques
     set status = 'replaced',
         replaced_by_cheque_id = v_new_id,
         bounced_at = coalesce(bounced_at, now()),
         bounce_reason = coalesce(p_reason, bounce_reason)
   where id = p_original_id;

  -- The rent period this cheque covered now expects the replacement, so the
  -- ledger tracks the live cheque in the chain rather than a dead one.
  update public.rent_charges
     set cheque_id = v_new_id
   where cheque_id = p_original_id
     and org_id = v_org_id
     and deleted_at is null;

  return v_new_id;
end
$fn$;

revoke all on function
  public.replace_cheque(uuid, text, date, bigint, text, text, text)
  from public;
grant execute on function
  public.replace_cheque(uuid, text, date, bigint, text, text, text)
  to authenticated, service_role;

-- ── bounded distinct bank names, for the list's bank filter ─────────────────
--
-- The cheque list's bank-filter dropdown needs the distinct set of bank names in
-- the caller's org. Pulling every cheque's bank_name and de-duplicating in the
-- app is an unbounded scan on a table an office grows without limit (§13). This
-- pushes the DISTINCT to the database and caps the result, so the transfer is a
-- handful of short strings regardless of cheque count. SECURITY INVOKER, so the
-- caller's own cheque RLS applies and one office never sees another's banks; the
-- manager-only cheque SELECT after 0011 means staff get an empty set here too.
-- p_limit is clamped to a sane ceiling; a real office has a few banks.
create or replace function public.cheque_bank_names(p_limit int default 100)
returns setof text
language sql
stable
security invoker
set search_path = public, pg_temp
as $fn$
  select distinct bank_name
    from public.cheques
   where deleted_at is null
     and bank_name is not null
     and bank_name <> ''
   order by bank_name
   limit greatest(1, least(coalesce(p_limit, 100), 500))
$fn$;

revoke all on function public.cheque_bank_names(int) from public;
grant execute on function public.cheque_bank_names(int) to authenticated, service_role;

-- Re-run 0006's whole self-check: forced RLS and a policy on every table, and no
-- security-definer object broke an invariant. All functions above are INVOKER.
select public.assert_security_invariants();
