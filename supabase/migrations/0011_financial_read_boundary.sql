-- 0011_financial_read_boundary.sql
--
-- Step 3 review follow-up. Two changes, one theme: the rent-charge and cheque
-- FIGURES are a manager-and-owner surface (§2 keeps financial detail off the
-- Staff role), and that boundary belongs at RLS, not only in a page's markup.
--
-- 1. rent_charges and cheques lose their staff SELECT policy. A staff member is
--    data entry: they CREATE a contract and its schedule, but the amounts on
--    that schedule are a financial surface they do not read. Before this, a
--    staff token could read every amount straight off the Data API
--    (supabase.from('cheques').select('amount_baisa')) — the contract detail
--    page merely hid the ledger in its presentation layer. The SELECT is raised
--    to manager+; staff keep INSERT and UPDATE, which is what recording a
--    contract's schedule and correcting a row need, and keep SELECT on the
--    contracts table itself (a contract's own facts are not a financial total).
--    The tenant-portal and platform SELECT policies are untouched.
--
-- 2. public.insert_contract_schedule (0009) is re-created so it no longer reads
--    a row back. It generated each cheque's id with `returning id into
--    v_cheque_id`, and an INSERT ... RETURNING is checked against the table's
--    SELECT policy: with the staff SELECT gone, the RETURNING would fail for the
--    very staff commit the function exists to serve ("new row violates row-level
--    security policy"). Generating the id with gen_random_uuid() up front and
--    inserting it explicitly needs only the INSERT policy (WITH CHECK), which
--    staff still hold, so a staff-created contract still writes its whole cheque
--    + rent-charge ledger. The function stays SECURITY INVOKER on purpose: every
--    child insert is still subject to the same RLS WITH CHECK as a hand-written
--    one (org scope, can_write_product, parent_in_current_org), the read-only
--    org is still refused at the insert, and the per-cheque audit trigger still
--    fires under the caller's identity. Nothing about its atomicity or its org
--    check changes; only the id no longer round-trips through a SELECT.
--
-- The trigger-maintained contracts.balance_baisa is unaffected: it is recomputed
-- by public.sync_contract_balance(), which is SECURITY DEFINER and sums the
-- ledger with the owner's privileges, so it never depended on the caller's
-- SELECT. The staff-gated *_internal views (0006) are security_invoker = false
-- and likewise read the base tables as their owner, so recording a note on a
-- rent charge still works for staff.
--
-- Must go to live: this is an RLS tightening plus a function replacement, both
-- of which the running database already relies on for step 3.

-- ── the schedule commit, without a read-back ────────────────────────────────

create or replace function public.insert_contract_schedule(
  p_contract_id uuid,
  p_charges     jsonb
) returns void
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_org_id    uuid;
  v_charge    jsonb;
  v_cheque    jsonb;
  v_cheque_id uuid;
begin
  -- The org comes from the contract, resolved against WHO IS ASKING (RLS on this
  -- read, restated as org_id = app.current_org_id()); a contract in another
  -- office or one the caller cannot see returns no row and the schedule is
  -- refused rather than written into an org the caller does not hold.
  select org_id into v_org_id
    from public.contracts
   where id = p_contract_id
     and org_id = app.current_org_id()
     and deleted_at is null;

  if v_org_id is null then
    raise exception 'contract % is not available to this caller', p_contract_id
      using errcode = 'check_violation';
  end if;

  for v_charge in
    select value from jsonb_array_elements(coalesce(p_charges, '[]'::jsonb))
  loop
    v_cheque_id := null;
    v_cheque := v_charge->'cheque';

    if v_cheque is not null and jsonb_typeof(v_cheque) = 'object' then
      -- The id is generated here and inserted explicitly rather than captured
      -- from a RETURNING clause: RETURNING is checked against the SELECT policy,
      -- which staff no longer hold on cheques (0011), and this function must keep
      -- working for a staff-created contract. A plain INSERT is governed only by
      -- the WITH CHECK insert policy, which staff do hold.
      v_cheque_id := gen_random_uuid();

      insert into public.cheques (
        id, org_id, contract_id, cheque_number, bank_name, account_name,
        amount_baisa, due_date, status
      )
      values (
        v_cheque_id,
        v_org_id,
        p_contract_id,
        v_cheque->>'cheque_number',
        nullif(v_cheque->>'bank_name', ''),
        nullif(v_cheque->>'account_name', ''),
        (v_cheque->>'amount_baisa')::bigint,
        (v_cheque->>'due_date')::date,
        'pending'
      );
    end if;

    insert into public.rent_charges (
      org_id, contract_id, due_date, period_start, period_end,
      amount_baisa, status, cheque_id
    )
    values (
      v_org_id,
      p_contract_id,
      (v_charge->>'due_date')::date,
      (v_charge->>'period_start')::date,
      (v_charge->>'period_end')::date,
      (v_charge->>'amount_baisa')::bigint,
      coalesce((v_charge->>'status')::public.rent_charge_status, 'upcoming'),
      v_cheque_id
    );
  end loop;
end;
$fn$;

revoke all on function public.insert_contract_schedule(uuid, jsonb) from public;
grant execute on function public.insert_contract_schedule(uuid, jsonb)
  to authenticated, service_role;

-- ── financial figures are manager+ at the RLS layer ─────────────────────────

-- cheques: the staff read is withdrawn and the surface raised to manager+. The
-- staff INSERT and UPDATE policies (data entry during contract creation and
-- correction) and the platform SELECT are left exactly as 0006 wrote them.
drop policy if exists cheques_staff_select on public.cheques;
drop policy if exists cheques_manager_select on public.cheques;
create policy cheques_manager_select on public.cheques
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'manager')
  );

-- rent_charges: same move. The tenant-portal SELECT (a tenant reads their own
-- charges, §10) and the platform SELECT stay; only the staff read is raised.
drop policy if exists rent_charges_staff_select on public.rent_charges;
drop policy if exists rent_charges_manager_select on public.rent_charges;
create policy rent_charges_manager_select on public.rent_charges
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'manager')
  );

-- Re-run 0006's whole self-check with the new function and policies in place:
-- forced RLS and at least one policy still hold on every table, and no
-- security-definer function or view broke an invariant.
select public.assert_security_invariants();
