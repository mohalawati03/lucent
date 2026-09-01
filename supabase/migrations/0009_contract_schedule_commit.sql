-- Lucent Property: atomic commit for a contract's generated ledger (§8.2, §8.3,
-- step 3).
--
-- Creating a contract generates a schedule: one cheque per payment period when
-- the office was handed a cheque book, and one rent_charge per period, each
-- charge pointing at the cheque that covers it. The contract row itself is
-- inserted by the server action (so its numbering trigger and audit fire on a
-- plain insert); this function writes the SCHEDULE that hangs off it.
--
-- Why a function and not a loop of supabase-js inserts. RLS forces the order
-- (a cheque must exist before the charge that references its cheque_id), and
-- correctness forces atomicity: contracts.balance_baisa is maintained from the
-- rent_charges ledger by trigger, so a run that inserted three cheques and two
-- charges and then failed would leave a contract whose balance reconciles to
-- nothing real. PostgREST cannot hold one transaction across the N cheque and N
-- charge inserts, so those 2N statements would be 2N transactions from a server
-- action. This makes them one. It is NOT here for race-safety (the contract
-- number is already race-safe in the numbering trigger); the schedule MATH stays
-- in application code (apps/app/src/lib/contracts/generate.ts, unit-tested), and
-- this only writes the rows that math produced. On any failure it raises, and the
-- caller soft-deletes the contract it had created (§7, never a hard delete).
--
-- SECURITY INVOKER, deliberately. Every insert is subject to the same RLS
-- with-check as a hand-written one (org_id = current_org, can_write_product
-- 'property','staff', parent_in_current_org for the contract and cheque), and the
-- after-insert audit trigger on cheques records each one (§14 rule 6). There is
-- no definer privilege to leak and the service role is never involved (§14 rule
-- 9). The org is read FROM the contract, not trusted from an argument: RLS on
-- that read means a caller who names another office's contract sees no row and is
-- refused, so a schedule can never be hung off a contract the caller cannot see.
--
-- It lives in public, not app, because the client reaches it through the Data
-- API (supabase.rpc), which exposes public but not app (see 0008's note). Being
-- SECURITY INVOKER it is not one of the definer functions assert_security_
-- invariants() polices, but PUBLIC execute is revoked and the grant named
-- explicitly to match every other function here.
--
-- The payload is one JSON array so the whole schedule arrives in a single call.
-- Each charge carries its cheque inline (or null); the loop inserts the cheque
-- first, captures its id, and writes the charge pointing at it.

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
  -- The org comes from the contract, resolved against WHO IS ASKING rather than
  -- taken on faith from the id handed in: the row must be the caller's own org
  -- (app.current_org_id()), which RLS on this read already enforces and which is
  -- restated here so the function answers differently to different callers. A
  -- contract in another office, or one the caller cannot see, returns no row and
  -- the schedule is refused rather than written into an org the caller does not
  -- hold.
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
      insert into public.cheques (
        org_id, contract_id, cheque_number, bank_name, account_name,
        amount_baisa, due_date, status
      )
      values (
        v_org_id,
        p_contract_id,
        v_cheque->>'cheque_number',
        nullif(v_cheque->>'bank_name', ''),
        nullif(v_cheque->>'account_name', ''),
        (v_cheque->>'amount_baisa')::bigint,
        (v_cheque->>'due_date')::date,
        'pending'
      )
      returning id into v_cheque_id;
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

-- Re-run 0006's whole self-check with this function in the catalogue: it proves,
-- among the rest, that no security-definer function in public or app is left
-- executable by PUBLIC. This function is invoker, so it is not the subject, but
-- the call still fails the migration here if anything in the file broke an
-- invariant rather than shipping it.
select public.assert_security_invariants();
