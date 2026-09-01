-- 0014_record_payment.sql
--
-- Step 5 (payments and receipts, §8.5). The money core of the step: recording a
-- payment the office received (cash, cheque, bank transfer, card, or an online
-- payment already settled) and applying it to the rent charge(s) it settles,
-- reversing a recorded payment, and restoring a reversed one. All of it runs in
-- ONE transaction under the caller's own session per call, so the receipt-number
-- trigger, the received_by / deleted_by attribution triggers, the payments audit
-- trigger (0006) and the trigger-maintained contract balance (0004) all fire
-- exactly as they would for a hand-written statement. The service role is never
-- used.
--
-- ── the allocation record, and why a small table earns its place (§7, §17) ───
--
-- A payment can settle one charge, part of one, or several oldest-first — and a
-- reversed payment must un-apply EXACTLY what it applied, to the baisa. The
-- payments row carries a single rent_charge_id, which cannot describe a payment
-- split across charges, so reversing a multi-charge payment from that column
-- alone would over-decrement one charge and under-restore the rest. public.
-- payment_allocations records the split: one row per charge a payment touched,
-- with the baisa it put there. It is the minimum structure that makes both
-- multi-charge application AND exact reversal correct; it is not a general ledger
-- and it is not scope creep, it is the join that "apply a payment to the
-- charge(s) it settles" requires once reversal exists. amount_paid_baisa on a
-- charge stays the fast denormalised figure the ledger reads; the allocations are
-- the audit of how it got there.
--
-- ── why these are SECURITY DEFINER, when 0009/0011/0012 were INVOKER ─────────
--
-- 0011 raised rent_charges SELECT to manager+: a staff member may UPDATE a charge
-- (amount_paid_baisa and status are in their grant) but may NOT read one, and
-- recording a payment is staff-level data entry (§2, payments_staff_insert).
-- Applying a payment needs to READ each charge's amounts to allocate oldest-first
-- and to decide overpayment; reversing needs to read the allocations, which carry
-- charge amounts. A SECURITY INVOKER function cannot do those reads as staff — the
-- exact step-3/step-4 lesson where insert_contract_schedule and replace_cheque
-- had to drop their RETURNING. So these are SECURITY DEFINER and read as their
-- owner, and RESTATE in the body every guard the RLS they bypass would have
-- enforced:
--   * the organisation is app.current_org_id() (never trusted from an argument),
--   * record: app.can_write_product('property','staff'); reverse/restore:
--     app.can_write_product('property','manager') — §2 keeps changing a recorded
--     payment on the manager role (payments_manager_update). Either check is also
--     the read_only/cancelled write lock (§11) an INVOKER got free from the policy,
--   * the contract, charge and cheque named must belong to that organisation,
--   * only that organisation's own charges and allocations are read or written.
-- auth.uid() still names the client inside a definer body, so received_by and
-- deleted_by are stamped to the real person and the audit trigger attributes the
-- row correctly.
--
-- ── race-safety (§14 rule 10 for the number, and the money either way) ───────
--
-- receipt_number is assigned by the BEFORE INSERT trigger from
-- next_receipt_number(), whose `update org_settings ... returning` takes the
-- settings row lock, so two payments recorded in the same instant get consecutive
-- numbers, never the same one. This function does NOT supply receipt_number and
-- could not (the column is withheld from every client grant). The charge writes
-- are relative increments/decrements under the row lock the UPDATE takes, so a
-- second call touching the same charge blocks and then adds to the value this one
-- wrote: no update is lost. record's candidate charges are additionally selected
-- FOR UPDATE so the whole oldest-first allocation is computed under the locks.
--
-- ── allocation policy: oldest-first, and every baisa lands on a charge ───────
--
-- The payment is spread over the contract's live, non-waived charges that still
-- owe, in due-date order (oldest first). When a charge is named (p_rent_charge_id,
-- the charge the office says it is settling) that charge is applied first and any
-- surplus cascades to the next oldest. Each charge takes min(remaining, its
-- outstanding), moving to 'paid' when the payment closes it and 'partially_paid'
-- when it only reduces it. The payments row records the first charge it touched;
-- the full split is the allocation rows.
--
-- ── overpayment policy: REJECT, so no baisa is invented or lost ──────────────
--
-- If the amount exceeds everything the contract still owes, the whole call is
-- refused. The schema has no credit-balance ledger and adding one is out of
-- step-5 scope (§17), so a surplus has nowhere to live and recording money a
-- contract does not owe would misstate the office's books. On success the amount
-- always ties out exactly to the sum of its allocations.
--
-- contracts.balance_baisa is NOT touched here: sync_contract_balance() (0004), a
-- definer AFTER trigger on rent_charges, recomputes it from the ledger on every
-- amount_paid_baisa / status change. Maintaining it here too would be the double
-- write that trigger exists to prevent.
--
-- Must go to live: the step-5 record-payment surface calls these RPCs.

-- ── the allocation table ─────────────────────────────────────────────────────

create table if not exists public.payment_allocations (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  payment_id     uuid not null references public.payments(id) on delete cascade,
  rent_charge_id uuid not null references public.rent_charges(id) on delete cascade,
  amount_baisa   bigint not null check (amount_baisa > 0),
  -- soft-deleted, in lockstep with its payment, when the payment is reversed, so
  -- a restore re-applies the EXACT original split rather than re-deriving one
  -- against charges that may have moved since (§7, never lose the record).
  deleted_at     timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists payment_allocations_payment_idx
  on public.payment_allocations (payment_id);
create index if not exists payment_allocations_charge_idx
  on public.payment_allocations (rent_charge_id);
create index if not exists payment_allocations_org_idx
  on public.payment_allocations (org_id);

alter table public.payment_allocations enable row level security;
alter table public.payment_allocations force row level security;

-- The split of a payment across charges is a rent-charge financial figure, so it
-- sits on the same rung 0011 put rent_charges on: manager+ read, never staff. The
-- client never WRITES this table — there is no insert/update/delete grant below,
-- so the only writers are the definer RPCs in this file and the service role. A
-- manager may read the breakdown; the platform support session may read it under
-- its audited window.
drop policy if exists payment_allocations_manager_select on public.payment_allocations;
create policy payment_allocations_manager_select on public.payment_allocations
  for select to authenticated
  using (
    org_id = app.current_org_id()
    and app.has_product_role('property', 'manager')
  );

drop policy if exists payment_allocations_platform_select on public.payment_allocations;
create policy payment_allocations_platform_select on public.payment_allocations
  for select to authenticated
  using (app.has_support_session(org_id));

-- Read only, column-named, manager-gated by the policy above. No insert, update
-- or delete grant: a client cannot forge, move or erase an allocation, only the
-- definer RPCs write them. This also keeps the table off the table-wide-write
-- self-check trivially.
grant select (
  id, org_id, payment_id, rent_charge_id, amount_baisa, deleted_at, created_at
) on public.payment_allocations to authenticated;

-- The trusted backend role holds every privilege on every customer table (the
-- 0006 grant loop did this for the tables that existed then); this new table
-- joins them, so the seed, background jobs and the definer RPCs' owner path work
-- exactly as they do elsewhere. service_role bypasses RLS but still needs the
-- table grant.
grant all on public.payment_allocations to service_role;

-- ── shared: the status a charge should carry for a given paid/amount/date ────
--
-- One place for the rule both apply and reverse need, so the two can never
-- disagree. paid closes at full; a positive part is partially_paid; and a charge
-- back to zero takes the same date-driven base status run_contract_transitions()
-- (0010) would give it — overdue past its date, due on the day, upcoming before.
-- waived is terminal and never recomputed, so it is not produced here.
create or replace function public.rent_charge_status_for(
  p_amount_baisa      bigint,
  p_amount_paid_baisa bigint,
  p_due_date          date
) returns public.rent_charge_status
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when p_amount_paid_baisa >= p_amount_baisa then 'paid'
    when p_amount_paid_baisa > 0               then 'partially_paid'
    when p_due_date < current_date             then 'overdue'
    when p_due_date = current_date             then 'due'
    else 'upcoming'
  end::public.rent_charge_status
$fn$;

revoke all on function public.rent_charge_status_for(bigint, bigint, date) from public;
grant execute on function public.rent_charge_status_for(bigint, bigint, date)
  to authenticated, service_role;

-- ── record a payment and apply it ────────────────────────────────────────────
--
-- p_method is text, not the enum, so the Data API resolves supabase.rpc without
-- an explicit ::public.payment_method cast at the call site; it is cast inside,
-- and an invalid method raises rather than being silently dropped.
create or replace function public.record_payment(
  p_contract_id    uuid,
  p_amount_baisa   bigint,
  p_method         text,
  p_rent_charge_id uuid        default null,
  p_reference      text        default null,
  p_cheque_id      uuid        default null,
  p_received_at    timestamptz default null,
  p_notes          text        default null
) returns table (payment_id uuid, receipt_number text)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org        uuid := app.current_org_id();
  v_remaining  bigint := p_amount_baisa;
  v_apply      bigint;
  v_charge     record;
  v_charge_ids uuid[] := array[]::uuid[];
  v_amounts    bigint[] := array[]::bigint[];
  v_payment_id uuid;
  v_receipt    text;
begin
  if p_amount_baisa is null or p_amount_baisa <= 0 then
    raise exception 'a payment amount must be a positive number of baisa'
      using errcode = 'check_violation';
  end if;

  if v_org is null or not app.can_write_product('property', 'staff') then
    raise exception 'not permitted to record a payment for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.contracts
   where id = p_contract_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'contract % is not available to this caller', p_contract_id
      using errcode = 'check_violation';
  end if;

  if p_cheque_id is not null and not app.parent_in_current_org('cheque', p_cheque_id) then
    raise exception 'cheque % is not available to this caller', p_cheque_id
      using errcode = 'check_violation';
  end if;

  if p_rent_charge_id is not null then
    perform 1 from public.rent_charges
     where id = p_rent_charge_id
       and contract_id = p_contract_id
       and org_id = v_org
       and deleted_at is null
       and status <> 'waived'
       and amount_paid_baisa < amount_baisa;
    if not found then
      raise exception 'rent charge % is not available to receive a payment', p_rent_charge_id
        using errcode = 'check_violation';
    end if;
  end if;

  -- The named charge first, then oldest by due date. FOR UPDATE locks each row so
  -- a concurrent record_payment on the same charge serialises behind this one.
  for v_charge in
    select id, amount_baisa, amount_paid_baisa,
           (amount_baisa - amount_paid_baisa) as outstanding
      from public.rent_charges
     where contract_id = p_contract_id
       and org_id = v_org
       and deleted_at is null
       and status <> 'waived'
       and amount_paid_baisa < amount_baisa
     order by
       case when p_rent_charge_id is not null and id = p_rent_charge_id then 0 else 1 end,
       due_date asc,
       id asc
     for update
  loop
    exit when v_remaining <= 0;

    v_apply := least(v_remaining, v_charge.outstanding);
    if v_apply <= 0 then
      continue;
    end if;

    update public.rent_charges
       set amount_paid_baisa = amount_paid_baisa + v_apply,
           status = public.rent_charge_status_for(amount_baisa, amount_paid_baisa + v_apply, due_date)
     where id = v_charge.id;

    v_charge_ids := array_append(v_charge_ids, v_charge.id);
    v_amounts    := array_append(v_amounts, v_apply);
    v_remaining  := v_remaining - v_apply;
  end loop;

  if v_remaining > 0 then
    raise exception
      'payment of % baisa exceeds the outstanding balance on contract % by % baisa',
      p_amount_baisa, p_contract_id, v_remaining
      using errcode = 'check_violation';
  end if;

  -- receipt_number omitted (assigned race-safely by trigger); received_by omitted
  -- (stamped from the session by trigger); rent_charge_id names the first charge
  -- the money landed on. The audit trigger records the insert.
  insert into public.payments (
    org_id, contract_id, rent_charge_id, cheque_id,
    amount_baisa, method, reference, received_at, notes
  )
  values (
    v_org, p_contract_id,
    case when array_length(v_charge_ids, 1) > 0 then v_charge_ids[1] else null end,
    p_cheque_id,
    p_amount_baisa, p_method::public.payment_method,
    nullif(btrim(p_reference), ''), coalesce(p_received_at, now()),
    nullif(btrim(p_notes), '')
  )
  returning id, payments.receipt_number into v_payment_id, v_receipt;

  -- One allocation row per charge touched, so a later reversal un-applies the
  -- exact split. Sums to p_amount_baisa (the overpayment check above guarantees
  -- v_remaining reached zero).
  if array_length(v_charge_ids, 1) > 0 then
    insert into public.payment_allocations (org_id, payment_id, rent_charge_id, amount_baisa)
    select v_org, v_payment_id, t.cid, t.amt
      from unnest(v_charge_ids, v_amounts) as t(cid, amt);
  end if;

  payment_id := v_payment_id;
  receipt_number := v_receipt;
  return next;
end
$fn$;

revoke all on function
  public.record_payment(uuid, bigint, text, uuid, text, uuid, timestamptz, text)
  from public;
grant execute on function
  public.record_payment(uuid, bigint, text, uuid, text, uuid, timestamptz, text)
  to authenticated, service_role;

-- ── reverse a recorded payment (§8.16 undo, manager+) ────────────────────────
--
-- Voiding a payment un-applies its allocations from the charges (restoring the
-- ledger and, by the balance trigger, the contract balance) and soft-deletes the
-- row and its allocations. Never a hard delete: a payment is financial history
-- (§7, §14 rule 7), and the reversal is itself recorded by the payments audit
-- trigger and by deleted_by (stamped from the session).
create or replace function public.reverse_payment(p_payment_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org   uuid := app.current_org_id();
  v_alloc record;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to reverse a payment for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.payments
   where id = p_payment_id and org_id = v_org and deleted_at is null;
  if not found then
    raise exception 'payment % is not available to reverse', p_payment_id
      using errcode = 'check_violation';
  end if;

  -- Relative decrement under the charge row lock the UPDATE takes: the applied
  -- baisa comes back off, and the status recomputes to paid / partially_paid or
  -- to its date-driven base when the charge is empty again.
  for v_alloc in
    select id, rent_charge_id, amount_baisa
      from public.payment_allocations
     where payment_id = p_payment_id and org_id = v_org and deleted_at is null
     for update
  loop
    update public.rent_charges
       set amount_paid_baisa = amount_paid_baisa - v_alloc.amount_baisa,
           status = public.rent_charge_status_for(
                      amount_baisa, amount_paid_baisa - v_alloc.amount_baisa, due_date)
     where id = v_alloc.rent_charge_id and org_id = v_org;
  end loop;

  update public.payment_allocations
     set deleted_at = now()
   where payment_id = p_payment_id and org_id = v_org and deleted_at is null;

  -- deleted_by is stamped from the session by stamp_deleted_by(); the freeze and
  -- audit triggers fire on this update. receipt_number is untouched, so freeze
  -- passes.
  update public.payments
     set deleted_at = now()
   where id = p_payment_id and org_id = v_org and deleted_at is null;
end
$fn$;

revoke all on function public.reverse_payment(uuid) from public;
grant execute on function public.reverse_payment(uuid) to authenticated, service_role;

-- ── restore a reversed payment (§8.16 undo of the undo, manager+) ────────────
--
-- Re-applies the exact original allocations and un-deletes the row. Refused if a
-- charge it settled has since been paid by another payment (re-applying would
-- push it over its amount): the office is told rather than silently overpaying a
-- charge or losing the restore.
create or replace function public.restore_payment(p_payment_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org    uuid := app.current_org_id();
  v_alloc  record;
  v_amount bigint;
  v_paid   bigint;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to restore a payment for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.payments
   where id = p_payment_id and org_id = v_org and deleted_at is not null;
  if not found then
    raise exception 'payment % is not available to restore', p_payment_id
      using errcode = 'check_violation';
  end if;

  for v_alloc in
    select id, rent_charge_id, amount_baisa
      from public.payment_allocations
     where payment_id = p_payment_id and org_id = v_org and deleted_at is not null
     for update
  loop
    select amount_baisa, amount_paid_baisa
      into v_amount, v_paid
      from public.rent_charges
     where id = v_alloc.rent_charge_id and org_id = v_org and deleted_at is null
     for update;
    if not found then
      raise exception 'the charge this payment settled is no longer available'
        using errcode = 'check_violation';
    end if;
    if v_paid + v_alloc.amount_baisa > v_amount then
      raise exception 'cannot restore: a charge this payment settled has since been paid'
        using errcode = 'check_violation';
    end if;

    update public.rent_charges
       set amount_paid_baisa = amount_paid_baisa + v_alloc.amount_baisa,
           status = public.rent_charge_status_for(
                      amount_baisa, amount_paid_baisa + v_alloc.amount_baisa, due_date)
     where id = v_alloc.rent_charge_id and org_id = v_org;
  end loop;

  update public.payment_allocations
     set deleted_at = null
   where payment_id = p_payment_id and org_id = v_org and deleted_at is not null;

  -- deleted_by is cleared by stamp_deleted_by() when deleted_at goes null.
  update public.payments
     set deleted_at = null
   where id = p_payment_id and org_id = v_org and deleted_at is not null;
end
$fn$;

revoke all on function public.restore_payment(uuid) from public;
grant execute on function public.restore_payment(uuid) to authenticated, service_role;

-- Re-run 0006's whole self-check with the new table and functions in the
-- catalogue: forced RLS and a policy on payment_allocations, no table-wide write
-- grant on it, and every definer function above has PUBLIC execute revoked and a
-- pinned search_path.
select public.assert_security_invariants();
