-- 0028_payment_gateways.sql
--
-- Step 14 (§8.5 online payments, §8.5.1 payment security) — the SQL half of the
-- pluggable payment-gateway layer, and the security backbone the application
-- code stands on. It ships INERT: every gateway is disabled by default and this
-- migration adds no gateway, no credential and no platform merchant account.
--
-- ── what this file does NOT do (the schema already exists) ───────────────────
--
-- The gateway TABLES, ENUMS, forced RLS, revokes, column grants and owner-only
-- policies were all shipped earlier and must not be recreated here:
--   * public.payment_gateway_connections and public.payment_webhook_events —
--     created in 0004 (0004:569, 0004:597), with the encrypted-blob columns
--     (credentials_encrypted, webhook_secret_encrypted) already a bytea, off
--     every client grant (0006:4388) so no client token can ever read or write
--     ciphertext, and owner-only SELECT/UPDATE policies (0006:3471). The client
--     UPDATE grant is three flags only (display_name, is_enabled, is_default);
--     there is NO client INSERT grant and NO INSERT policy, so a connection row
--     can only be born server-side, through the definer write path below.
--   * the enums payment_method{..,card,online}, payment_provider{thawani,tap,..}
--     and currency_code — all in 0003, all complete.
--   * organizations.currency + currency_exponent (0003) — the minor-unit
--     exponent is read at presentation; this file never assumes 1000.
--
-- So 0028 is PURE SCHEMA of three definer functions and nothing else. It has no
-- dependency on Supabase Vault or pgsodium (neither is installed on this
-- project, and PGlite has neither), so it applies on live regardless of whether
-- the app-level master key has been provisioned yet: the crypto that key guards
-- lives in TypeScript (apps/app/src/lib/payments/gateway/crypto.ts) and fails
-- closed at call time, never here.
--
-- ── the three functions ──────────────────────────────────────────────────────
--
--   public.record_online_payment(...)  — the WEBHOOK-SAFE credit path. §8.5.1
--     requires the money is credited only after a signature-verified webhook,
--     and record_payment (0014) cannot be reused for it: record_payment binds to
--     app.current_org_id() + app.can_write_product('property','staff'), which a
--     service-role webhook (no signed-in staff session) does not have. This
--     function takes an EXPLICIT p_org_id instead of reading the session, is
--     granted to service_role ALONE (the webhook context), verifies currency and
--     rejects overpayment so no baisa is invented, and is idempotent on the
--     gateway session so replaying a webhook can never double-credit a contract.
--
--   public.save_gateway_credentials(...) — the OWNER-ONLY write path for the
--     encrypted blobs. The client holds no grant on credentials_encrypted /
--     webhook_secret_encrypted and no INSERT on the table, so a connection is
--     created and its secrets rotated only here. Restates the §8.5.1 gate in the
--     body — only the org OWNER, only while the org is writable — and writes an
--     explicit, REDACTED audit row (never the ciphertext).
--
--   public.clear_gateway_credentials(...) — owner-only removal: nulls the
--     secrets, disables the connection, and audits the removal (redacted).
--
-- Why the audit is written by hand rather than by the 0006 trigger: the audit
-- trigger copies the row VERBATIM (app.record_audit_row, 0006:2351), which on
-- this table would copy the encrypted blobs into audit_log, and
-- catalogue-invariants records payment_gateway_connections as trigger-exempt
-- tier-b for exactly that reason. app.can_read_audit_entity (0006:2099) already
-- admits an owner to read a payment_gateway_connections audit row, so the row is
-- anticipated — it just has to be written explicitly and redacted, which the two
-- owner-path functions below do.

-- ── record an online payment credited by a verified webhook ──────────────────
--
-- Mirrors the money core of record_payment (0014:244) — oldest-first allocation
-- across the contract's outstanding charges, overpayment rejected, one
-- payment_allocations row per charge touched so a later reversal un-applies the
-- exact split — but for the SERVICE-ROLE webhook context rather than a staff
-- session:
--   * org is an EXPLICIT argument, never app.current_org_id() (a webhook has no
--     session); the caller (the webhook route) has already resolved it from the
--     signature-verified connection that owns the webhook secret.
--   * CURRENCY is verified against organizations.currency before crediting —
--     never trust an amount or a currency from outside (§8.5.1). The amount is
--     bound by the ledger: applying more than the contract owes is rejected, so
--     a forged larger amount can never over-credit.
--   * IDEMPOTENT on the gateway session: if a payment already exists for this
--     org and gateway_session_id, that payment is returned and nothing new is
--     written, so a replayed or duplicated webhook never creates a second
--     payment row or double-credits a contract. (Event-level replay is stopped a
--     layer earlier by the unique (provider, external_event_id) on
--     payment_webhook_events; this is the money-level backstop.)
--
-- The payment row is inserted only here, at settlement, method='online' — never
-- a pending pre-insert, because "collected this month" sums payments.amount_baisa
-- (0016:115) and a pending row would overstate the office's income. The
-- receipt-number, attribution and audit triggers on payments fire exactly as for
-- any other payment; auth.uid() is null under service_role, so the audit row is
-- attributed to no person, which is what a machine credit is.
create or replace function public.record_online_payment(
  p_org_id            uuid,
  p_contract_id       uuid,
  p_amount_baisa      bigint,
  p_currency          text,
  p_gateway_session_id text,
  p_external_event_id text        default null,
  p_gateway_status    text        default 'paid'
) returns table (payment_id uuid, receipt_number text)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_remaining  bigint := p_amount_baisa;
  v_apply      bigint;
  v_charge     record;
  v_charge_ids uuid[] := array[]::uuid[];
  v_amounts    bigint[] := array[]::bigint[];
  v_payment_id uuid;
  v_receipt    text;
  v_currency   public.currency_code;
begin
  if p_org_id is null then
    raise exception 'an online payment must name an organisation'
      using errcode = 'check_violation';
  end if;

  if p_amount_baisa is null or p_amount_baisa <= 0 then
    raise exception 'a payment amount must be a positive number of baisa'
      using errcode = 'check_violation';
  end if;

  if p_gateway_session_id is null or btrim(p_gateway_session_id) = '' then
    raise exception 'an online payment must carry a gateway session id'
      using errcode = 'check_violation';
  end if;

  -- The organisation must exist, and the amount's currency must be exactly the
  -- one it collects in. A currency that does not match is refused rather than
  -- coerced — the webhook does not get to decide what OMR means here.
  select currency into v_currency
    from public.organizations
   where id = p_org_id;
  if not found then
    raise exception 'organisation % is not available for an online payment', p_org_id
      using errcode = 'check_violation';
  end if;

  if p_currency is null or upper(btrim(p_currency)) <> v_currency::text then
    raise exception
      'online payment currency % does not match the organisation currency %',
      p_currency, v_currency
      using errcode = 'check_violation';
  end if;

  -- The contract must belong to that organisation and be live.
  perform 1 from public.contracts
   where id = p_contract_id and org_id = p_org_id and deleted_at is null;
  if not found then
    raise exception 'contract % is not available to receive an online payment', p_contract_id
      using errcode = 'check_violation';
  end if;

  -- IDEMPOTENCY. A webhook for a session already credited returns the existing
  -- payment and writes nothing: the same event twice never doubles the money.
  select p.id, p.receipt_number
    into v_payment_id, v_receipt
    from public.payments p
   where p.org_id = p_org_id
     and p.gateway_session_id = p_gateway_session_id
     and p.deleted_at is null
   limit 1;
  if found then
    payment_id := v_payment_id;
    receipt_number := v_receipt;
    return next;
    return;
  end if;

  -- The credit runs inside a SUBTRANSACTION so the concurrency backstop is atomic.
  -- If two genuinely concurrent deliveries for the same session race, one wins the
  -- insert and the other trips payments_gateway_session_uidx (23505). Catching that
  -- here rolls the whole block back to this savepoint — the charge updates this call
  -- just made AND the failed insert — so the loser leaves NO phantom credit on any
  -- charge; it then re-reads the winner's payment and returns it. Any other unique
  -- violation (not a session duplicate) is re-raised unchanged.
  begin
    -- Oldest-first across the contract's live, non-waived charges that still owe.
    -- FOR UPDATE serialises a concurrent credit on the same charge behind this one.
    for v_charge in
      select id, amount_baisa, amount_paid_baisa,
             (amount_baisa - amount_paid_baisa) as outstanding
        from public.rent_charges
       where contract_id = p_contract_id
         and org_id = p_org_id
         and deleted_at is null
         and status <> 'waived'
         and amount_paid_baisa < amount_baisa
       order by due_date asc, id asc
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

    -- Never credit more than the contract owes. The schema has no credit-balance
    -- ledger (§17), so a surplus has nowhere to live; the whole credit is refused
    -- and the webhook route flags it for reconciliation rather than inventing
    -- money on a contract that does not owe it.
    if v_remaining > 0 then
      raise exception
        'online payment of % baisa exceeds the outstanding balance on contract % by % baisa',
        p_amount_baisa, p_contract_id, v_remaining
        using errcode = 'check_violation';
    end if;

    insert into public.payments (
      org_id, contract_id, rent_charge_id,
      amount_baisa, method, reference, gateway_session_id, gateway_status, received_at
    )
    values (
      p_org_id, p_contract_id,
      case when array_length(v_charge_ids, 1) > 0 then v_charge_ids[1] else null end,
      p_amount_baisa, 'online',
      nullif(btrim(coalesce(p_external_event_id, '')), ''),
      p_gateway_session_id,
      nullif(btrim(coalesce(p_gateway_status, '')), ''),
      now()
    )
    returning id, payments.receipt_number into v_payment_id, v_receipt;

    if array_length(v_charge_ids, 1) > 0 then
      insert into public.payment_allocations (org_id, payment_id, rent_charge_id, amount_baisa)
      select p_org_id, v_payment_id, t.cid, t.amt
        from unnest(v_charge_ids, v_amounts) as t(cid, amt);
    end if;
  exception when unique_violation then
    -- Lost the race to payments_gateway_session_uidx: the session is already
    -- credited. Re-read that one payment (no deleted_at filter — the index has
    -- none) and return it, so both concurrent deliveries return the same payment
    -- with no error and no double-credit. If nothing matches the session, this was
    -- some OTHER unique violation and must not be swallowed — re-raise it.
    select p.id, p.receipt_number
      into v_payment_id, v_receipt
      from public.payments p
     where p.org_id = p_org_id
       and p.gateway_session_id = p_gateway_session_id
     limit 1;
    if not found then
      raise;
    end if;
    payment_id := v_payment_id;
    receipt_number := v_receipt;
    return next;
    return;
  end;

  payment_id := v_payment_id;
  receipt_number := v_receipt;
  return next;
end
$fn$;

-- Service role ALONE. This function takes an explicit org id rather than reading
-- the session, so it must never be reachable by a client token — only the
-- webhook route, running under the admin client after verifying a signature,
-- may call it.
revoke all on function
  public.record_online_payment(uuid, uuid, bigint, text, text, text, text)
  from public;
grant execute on function
  public.record_online_payment(uuid, uuid, bigint, text, text, text, text)
  to service_role;

-- ── owner-only: save (or rotate) a gateway's encrypted credentials ───────────
--
-- The only path that writes credentials_encrypted / webhook_secret_encrypted:
-- the client holds no grant on those columns and no INSERT on the table, so a
-- connection is born and its secrets rotated here and nowhere else. §8.5.1: only
-- the org OWNER may change gateway settings, and only while the org is writable
-- (§11) — both restated in the body, because a definer function runs as the
-- table owner and would otherwise bypass the very policies that say so.
--
-- The blobs arrive already AES-256-GCM ciphertext (the TS crypto seam encrypts
-- before calling; the master key never touches the database). The fingerprint is
-- the only thing about a secret that is ever safe to show, and it is all that
-- comes back — the plaintext is never returned, never even masked (write-only
-- from the UI). is_enabled is left at its default false on create, so a
-- freshly-saved gateway is INERT until the owner turns it on; a rotate leaves
-- is_enabled/is_default untouched and only resets the verification stamps.
create or replace function public.save_gateway_credentials(
  p_provider                 text,
  p_display_name             text,
  p_currency                 text,
  p_credentials_encrypted    bytea,
  p_credentials_fingerprint  text,
  p_webhook_secret_encrypted bytea
) returns table (
  out_connection_id           uuid,
  out_provider                text,
  out_credentials_fingerprint text,
  out_is_enabled              boolean,
  out_last_verified_at        timestamptz
)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org          uuid := app.current_org_id();
  v_actor        uuid := auth.uid();
  v_org_currency public.currency_code;
  v_id           uuid;
  v_enabled      boolean;
  v_verified     timestamptz;
  v_created      boolean;
begin
  if v_org is null or not app.has_org_role('owner') or not app.org_is_writable() then
    raise exception 'only the organisation owner may change gateway settings'
      using errcode = 'insufficient_privilege';
  end if;

  if p_credentials_encrypted is null or length(p_credentials_encrypted) = 0 then
    raise exception 'gateway credentials must be provided as an encrypted blob'
      using errcode = 'check_violation';
  end if;

  -- §8.5.1 + the money invariant: a connection may collect ONLY in the org's own
  -- currency. A mismatched connection (e.g. AED saved while the org bills OMR)
  -- would charge the org's minor-unit amount interpreted in the wrong currency at
  -- the provider (an overcharge), and the settlement webhook would then fail
  -- record_online_payment's org-currency check — an orphaned overcharge. Refuse it
  -- at the source rather than let such a row ever exist.
  select currency into v_org_currency
    from public.organizations
   where id = v_org;
  if v_org_currency is null then
    raise exception 'organisation % has no currency configured', v_org
      using errcode = 'check_violation';
  end if;
  if upper(btrim(coalesce(p_currency, ''))) <> v_org_currency::text then
    raise exception
      'gateway currency % does not match the organisation currency %',
      coalesce(nullif(btrim(coalesce(p_currency, '')), ''), '(none)'), v_org_currency
      using errcode = 'check_violation';
  end if;

  insert into public.payment_gateway_connections (
    org_id, provider, display_name, currency,
    credentials_encrypted, credentials_fingerprint, webhook_secret_encrypted,
    created_by, last_verified_at, last_error
  )
  values (
    v_org, p_provider::public.payment_provider,
    nullif(btrim(coalesce(p_display_name, '')), ''),
    coalesce(nullif(btrim(coalesce(p_currency, '')), ''), 'OMR')::public.currency_code,
    p_credentials_encrypted, p_credentials_fingerprint, p_webhook_secret_encrypted,
    v_actor, null, null
  )
  on conflict (org_id, provider) do update
    set display_name             = excluded.display_name,
        currency                 = excluded.currency,
        credentials_encrypted    = excluded.credentials_encrypted,
        credentials_fingerprint  = excluded.credentials_fingerprint,
        webhook_secret_encrypted = excluded.webhook_secret_encrypted,
        -- a rotate re-arms verification but leaves the on/off + default flags as
        -- the owner set them
        last_verified_at         = null,
        last_error               = null,
        updated_at               = now()
  returning id, is_enabled, last_verified_at,
            (xmax = 0) as created
    into v_id, v_enabled, v_verified, v_created;

  -- Explicit, REDACTED audit row: the fingerprint and provider, never the
  -- ciphertext and never the plaintext. record_audit_row is not used here (it
  -- copies the row verbatim, blobs and all); the owner may read this row through
  -- app.can_read_audit_entity. Written as the table owner, which is the same
  -- role the 0006 audit trigger runs as.
  insert into public.audit_log (
    org_id, user_id, action, entity_type, entity_id, before_json, after_json
  )
  values (
    v_org, v_actor,
    'payment_gateway_connections.' || case when v_created then 'created' else 'updated' end,
    'payment_gateway_connections', v_id,
    null,
    jsonb_build_object(
      'provider', p_provider,
      'credentials_fingerprint', p_credentials_fingerprint,
      'is_enabled', v_enabled
    )
  );

  out_connection_id := v_id;
  out_provider := p_provider;
  out_credentials_fingerprint := p_credentials_fingerprint;
  out_is_enabled := v_enabled;
  out_last_verified_at := v_verified;
  return next;
end
$fn$;

revoke all on function
  public.save_gateway_credentials(text, text, text, bytea, text, bytea)
  from public;
grant execute on function
  public.save_gateway_credentials(text, text, text, bytea, text, bytea)
  to authenticated, service_role;

-- ── owner-only: remove a gateway's credentials ───────────────────────────────
--
-- The disconnect path. Nulls the secrets and the fingerprint, turns the gateway
-- off and clears its default flag, and audits the removal (redacted). Same
-- owner-and-writable gate as save. Idempotent: removing a provider that is not
-- connected changes nothing and raises nothing.
create or replace function public.clear_gateway_credentials(
  p_provider text
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org   uuid := app.current_org_id();
  v_actor uuid := auth.uid();
  v_id    uuid;
begin
  if v_org is null or not app.has_org_role('owner') or not app.org_is_writable() then
    raise exception 'only the organisation owner may change gateway settings'
      using errcode = 'insufficient_privilege';
  end if;

  update public.payment_gateway_connections
     set credentials_encrypted    = null,
         webhook_secret_encrypted = null,
         credentials_fingerprint  = null,
         is_enabled               = false,
         is_default               = false,
         last_verified_at         = null,
         last_error               = null,
         updated_at               = now()
   where org_id = v_org
     and provider = p_provider::public.payment_provider
  returning id into v_id;

  if v_id is null then
    return;
  end if;

  insert into public.audit_log (
    org_id, user_id, action, entity_type, entity_id, before_json, after_json
  )
  values (
    v_org, v_actor,
    'payment_gateway_connections.deleted',
    'payment_gateway_connections', v_id,
    jsonb_build_object('provider', p_provider),
    null
  );
end
$fn$;

revoke all on function public.clear_gateway_credentials(text) from public;
grant execute on function public.clear_gateway_credentials(text)
  to authenticated, service_role;

-- ── a settled online session may back at most ONE payment, ever ──────────────
--
-- record_online_payment is idempotent on the gateway session by a SELECT, but a
-- SELECT alone does not serialise two genuinely concurrent deliveries of the same
-- session (both can miss the row and both proceed to insert). This partial unique
-- index makes the second row PHYSICALLY impossible, so the idempotency is enforced
-- by construction rather than by timing: the loser's insert raises 23505, which the
-- function catches and turns back into "already credited" (returning the winner's
-- payment) with no double-credit. Partial, because only an online settlement
-- carries a session id — a cash/cheque/transfer payment leaves it null and is
-- unconstrained (many nulls coexist). No deleted_at predicate on purpose: a session
-- settles exactly once ever, so even a voided/soft-deleted online payment must keep
-- blocking a re-credit of the same session.
create unique index if not exists payments_gateway_session_uidx
  on public.payments (org_id, gateway_session_id)
  where gateway_session_id is not null;

-- Re-run 0006's whole self-check with the three new definer functions in the
-- catalogue: PUBLIC execute revoked on each, search_path pinned on each, and no
-- table, grant or policy changed (this file created none).
select public.assert_security_invariants();
