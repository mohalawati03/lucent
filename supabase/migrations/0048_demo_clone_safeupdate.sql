-- 0048_demo_clone_safeupdate.sql
--
-- A one-line fix to 0046's demo_clone_organization(), restated in full.
--
-- The live project runs Supabase's pg-safeupdate guard on every Data API
-- request, which refuses a DELETE with no WHERE clause ("21000 DELETE requires
-- a WHERE clause"). The clone emptied its transaction-local id map with a
-- bare delete, so on the live database every visitor's first role pick failed
-- — while the PGlite suite, which has no such guard, stayed green. TRUNCATE is
-- outside the guard's reach and is the right verb for emptying a scratch
-- table anyway. Nothing else in the body changes.
--
-- Idempotent: one create-or-replace, grants restated.

create or replace function public.demo_clone_organization(
  p_template          uuid,
  p_org               uuid,
  p_slug              text,
  p_users             jsonb,
  p_personas          jsonb,
  p_expires_at        timestamptz,
  p_entry_secret_hash text,
  p_ip_hash           text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_tpl    public.organizations;
  v_rows   integer := 0;
  v_suffix text := upper(substr(replace(p_org::text, '-', ''), 1, 6));
  v_mapped text := 'exists (select 1 from pg_temp.demo_map mm where mm.old = s.%I)';
  v_token  text := 'encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, ''utf8'')), ''hex'')';
  v_portal text := '(select mm.new from pg_temp.demo_map mm where mm.old = s.portal_user_id)';
  v_table  text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'the demo clone is started by Lucent''s server, not by a client'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_tpl from public.organizations where id = p_template;
  if v_tpl.id is null or not v_tpl.is_demo or v_tpl.demo_sandbox then
    raise exception 'organisation % is not a demo template', p_template
      using errcode = 'check_violation';
  end if;
  if p_org is null or exists (select 1 from public.organizations where id = p_org) then
    raise exception 'the sandbox needs a fresh organisation id' using errcode = 'check_violation';
  end if;
  if coalesce(p_slug, '') !~ '^demo-[a-f0-9]{8,32}$' then
    raise exception 'a sandbox slug reads demo-<hex>' using errcode = 'check_violation';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '1 day' then
    raise exception 'a sandbox lives between now and one day from now' using errcode = 'check_violation';
  end if;
  if coalesce(p_entry_secret_hash, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'the entry secret arrives hashed (sha256 hex)' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_users) is distinct from 'object' or p_users = '{}'::jsonb then
    raise exception 'the sandbox needs its users' using errcode = 'check_violation';
  end if;

  perform set_config('lucent.demo_clone', 'on', true);

  create temp table if not exists demo_map (old uuid primary key, new uuid not null) on commit drop;
  truncate pg_temp.demo_map;

  insert into pg_temp.demo_map (old, new) values (p_template, p_org);
  -- Only the users the app minted an auth user for. A users row IS an auth
  -- user (users.id references auth.users), so an unmapped one cannot be copied.
  insert into pg_temp.demo_map (old, new)
    select key::uuid, value::uuid from jsonb_each_text(p_users);

  foreach v_table in array array[
    'org_products', 'user_product_roles', 'owners', 'tenants', 'buildings',
    'building_owners', 'units', 'contracts', 'cheques', 'rent_charges',
    'payments', 'payment_allocations', 'payment_submissions', 'expenses',
    'utility_bills', 'maintenance_requests', 'unit_sale_listings',
    'unit_sale_offers', 'unit_sale_installments', 'documents', 'notifications',
    'invitations', 'share_links', 'saved_views', 'unit_count_snapshots',
    'subscription_invoices', 'subscription_invoice_lines', 'audit_log'
  ] loop
    perform app.demo_map_ids(v_table, p_template);
  end loop;

  -- The office itself: a fresh address, no custom domain, marked a sandbox.
  v_rows := v_rows + app.demo_clone_rows('organizations', 'id', p_template, jsonb_build_object(
    'slug', quote_literal(p_slug),
    'custom_domain', 'null',
    'is_demo', 'true',
    'demo_sandbox', 'true'
  ));
  v_rows := v_rows + app.demo_clone_rows('org_settings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('org_products', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('users', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'id'));
  v_rows := v_rows + app.demo_clone_rows('user_product_roles', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('owners', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('tenants', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('buildings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('building_owners', 'org_id', p_template);
  -- Three references point forward (or at their own table), so they land in a
  -- second pass once every row they could name exists.
  v_rows := v_rows + app.demo_clone_rows('units', 'org_id', p_template,
    jsonb_build_object('sale_listing_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('contracts', 'org_id', p_template,
    jsonb_build_object('renewed_from_contract_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('cheques', 'org_id', p_template,
    jsonb_build_object('replaced_by_cheque_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('rent_charges', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payments', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_allocations', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_submissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('expenses', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('utility_bills', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('maintenance_requests', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_listings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_offers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_installments', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('documents', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('notifications', 'org_id', p_template,
    jsonb_build_object('dedupe_key', 'app.demo_remap_text(s.dedupe_key)'),
    format(v_mapped, 'user_id'));
  -- Tokens are never copied: each gets a fresh random hash, so no link minted
  -- for the template (or for another sandbox) opens anything in this one.
  v_rows := v_rows + app.demo_clone_rows('invitations', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('share_links', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('saved_views', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('unit_count_snapshots', 'org_id', p_template);
  -- Invoice numbers are unique across ALL of Lucent, so the copy's carry a
  -- suffix naming the sandbox.
  v_rows := v_rows + app.demo_clone_rows('subscription_invoices', 'org_id', p_template,
    jsonb_build_object('invoice_number', format('s.invoice_number || %L', '-D' || v_suffix)));
  v_rows := v_rows + app.demo_clone_rows('subscription_invoice_lines', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('dashboard_org_metrics', 'org_id', p_template, jsonb_build_object(
    'collections_series', 'app.demo_remap_text(s.collections_series::text)::jsonb',
    'occupancy_series', 'app.demo_remap_text(s.occupancy_series::text)::jsonb',
    'income_by_building', 'app.demo_remap_text(s.income_by_building::text)::jsonb',
    'due_week_series', 'app.demo_remap_text(s.due_week_series::text)::jsonb'
  ));
  v_rows := v_rows + app.demo_clone_rows('dashboard_metric_daily', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('audit_log', 'org_id', p_template);

  -- The second pass: the forward and self references, re-pointed at the twins.
  update public.units d
     set sale_listing_id = ml.new
    from public.units s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map ml on ml.old = s.sale_listing_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.contracts d
     set renewed_from_contract_id = mr.new
    from public.contracts s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.renewed_from_contract_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.cheques d
     set replaced_by_cheque_id = mr.new
    from public.cheques s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.replaced_by_cheque_id
   where s.org_id = p_template
     and d.id = mi.new;

  insert into public.demo_sandboxes
    (sandbox_org_id, template_org_id, auth_user_ids, personas, entry_secret_hash,
     ip_hash, expires_at)
  values (
    p_org,
    p_template,
    (select coalesce(array_agg(value::uuid), '{}') from jsonb_each_text(p_users)),
    coalesce(p_personas, '{}'::jsonb),
    p_entry_secret_hash,
    nullif(btrim(coalesce(p_ip_hash, '')), ''),
    p_expires_at
  );

  perform set_config('lucent.demo_clone', 'off', true);

  return jsonb_build_object('org_id', p_org, 'rows', v_rows);
end
$fn$;

revoke all on function public.demo_clone_organization(uuid, uuid, text, jsonb, jsonb, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.demo_clone_organization(uuid, uuid, text, jsonb, jsonb, timestamptz, text, text)
  to service_role;

select public.assert_security_invariants();
