-- 0063_demo_sales_and_sale_sites.sql
--
-- Three follow-ups to the sales module (0059-0062), found by building the demo
-- office around it.
--
--   1. A visitor's copy of the demo carries the sales side. demo_clone_
--      organization (0048's, restated in full) maps and copies the eight
--      tables 0057-0062 added: unit_owners, unit_availability_log,
--      unit_photos, sale_commissions, buyers, buyer_activities, developers and
--      developer_buildings. developer_members is not copied: each row is a
--      developer's own auth account, and a template login must never resolve
--      into somebody's copy (the same rule portal links keep).
--
--   2. A listing photo's path is unique per office, not across Lucent. The
--      copy keeps the template's photo rows pointing at the template's files
--      (the bucket is public; its delete policy keys on the caller's own office
--      folder, so a visitor's delete removes only their copy's row). One path
--      in two offices is therefore legitimate, and the old global index would
--      have refused every visitor's first role pick.
--
--   3. A property listed on its own (a villa, a plot, a farm: a 'standalone'
--      site, 0059) is stock for sale, not a rental vacancy. Its unit stays out
--      of the vacant-for-30-days alert, the Overview's occupancy (figure and
--      trend) and the vacancy queue. It still counts toward the bill: the
--      pricing page's active unit includes "listed for sale". Each function is
--      0056's, restated with that one predicate.
--
--   4. A whole building listed for sale shows its yield from its own rent roll
--      (the annual_income_omr attribute) when no single contract covers it.
--      app.listing_yield_percent is 0061's, with that fallback.
--
-- Idempotent: an index swap guarded by IF [NOT] EXISTS, and create-or-replace
-- with grants restated.

-- ===========================================================================
--  1. Photo paths, unique within an office
-- ===========================================================================

drop index if exists public.unit_photos_path_idx;
create unique index if not exists unit_photos_org_path_idx on public.unit_photos (org_id, path);

-- ===========================================================================
--  2. The demo copy carries the sales side
-- ===========================================================================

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
    'subscription_invoices', 'subscription_invoice_lines', 'audit_log',
    -- 0057-0062: the unit holdings, the sales side and the developers
    'unit_owners', 'unit_availability_log', 'unit_photos', 'sale_commissions',
    'buyers', 'buyer_activities', 'developers', 'developer_buildings'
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
  -- 0062: the developers and the buildings each may see. Their logins are
  -- auth accounts of their own and are never copied, so no developer's
  -- session can resolve into a visitor's copy.
  v_rows := v_rows + app.demo_clone_rows('developers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('developer_buildings', 'org_id', p_template);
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
  -- 0057/0059/0060: who holds each unit, its photos (the copy shows the
  -- template's files; the bucket's delete policy keys on the caller's own
  -- office folder, so a visitor can never remove them), the availability
  -- record, the commission book, and the buyers with their history.
  v_rows := v_rows + app.demo_clone_rows('unit_owners', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_photos', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_availability_log', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('sale_commissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('buyers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('buyer_activities', 'org_id', p_template);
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

-- ===========================================================================
--  3. A property for sale on its own is not a rental vacancy
-- ===========================================================================

create or replace function public.generate_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cheque_due_7     bigint := 0;
  v_cheque_due_1     bigint := 0;
  v_cheque_bounced   bigint := 0;
  v_contract_exp     bigint := 0;
  v_unit_vacant      bigint := 0;
  v_maintenance      bigint := 0;
  v_payment          bigint := 0;
  v_cr_expiring      bigint := 0;
  v_licence_expiring bigint := 0;
  v_permit_expiring  bigint := 0;
begin
  -- Trigger 1: cheque due in 7 days.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_due',
         'Cheque due in 7 days', 'شيك مستحق خلال 7 أيام',
         'Cheque ' || c.cheque_number || ' is due on ' || c.due_date,
         'الشيك ' || c.cheque_number || ' مستحق بتاريخ ' || c.due_date,
         'cheque', c.id,
         'cheque_due:' || c.id || ':7d'
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status in ('pending', 'deposited')
     and c.due_date = current_date + 7
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_due_7 = row_count;

  -- Trigger 2: cheque due tomorrow.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_due',
         'Cheque due tomorrow', 'شيك مستحق غدا',
         'Cheque ' || c.cheque_number || ' is due on ' || c.due_date,
         'الشيك ' || c.cheque_number || ' مستحق بتاريخ ' || c.due_date,
         'cheque', c.id,
         'cheque_due:' || c.id || ':1d'
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status in ('pending', 'deposited')
     and c.due_date = current_date + 1
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_due_1 = row_count;

  -- Trigger 3: cheque bounced.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_bounced',
         'Cheque bounced', 'شيك مرتجع',
         'Cheque ' || c.cheque_number || ' has bounced',
         'الشيك ' || c.cheque_number || ' ارتد',
         'cheque', c.id,
         'cheque_bounced:' || c.id
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status = 'bounced'
     and c.bounced_at is not null
     and c.bounced_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_bounced = row_count;

  -- Trigger 4: contract expiring, at 90 / 60 / 30 / 7 days.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'contract_expiring',
         'Contract expiring ' || app.days_phrase(c.days_left, 'en'),
         'عقد ينتهي ' || app.days_phrase(c.days_left, 'ar'),
         'Contract ' || c.contract_number || ' expires on ' || c.end_date,
         'العقد ' || c.contract_number || ' ينتهي بتاريخ ' || c.end_date,
         'contract', c.id,
         'contract_expiring:' || c.id || ':' || c.stage || 'd'
    from (
      select ct.id, ct.org_id, ct.contract_number, ct.end_date,
             (ct.end_date - current_date) as days_left,
             case
               when ct.end_date - current_date <= 7  then 7
               when ct.end_date - current_date <= 30 then 30
               when ct.end_date - current_date <= 60 then 60
               else 90
             end as stage
        from public.contracts ct
       where ct.deleted_at is null
         and ct.status in ('active', 'expiring')
         and ct.end_date between current_date and current_date + 90
    ) c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_contract_exp = row_count;

  -- Trigger 5: unit vacant beyond 30 days — homes and shops only.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select u.org_id, r.id, 'unit_vacant',
         'Unit vacant over 30 days', 'وحدة شاغرة لأكثر من 30 يوما',
         'Unit ' || u.unit_number || ' has been vacant since ' || u.vacant_since,
         'الوحدة ' || u.unit_number || ' شاغرة منذ ' || u.vacant_since,
         'unit', u.id,
         'unit_vacant:' || u.id || ':' || u.vacant_since
    from public.units u
    join public.user_product_roles upr
      on upr.org_id = u.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = u.org_id and r.is_active
   where u.deleted_at is null
     and u.archived_at is null
     and not app.is_income_source(u.type)
     -- 0063: a property listed on its own is for sale, not a rental vacancy
     and not exists (select 1 from public.buildings sb where sb.id = u.building_id and sb.kind = 'standalone')
     and u.status = 'vacant'
     and u.vacant_since is not null
     and u.vacant_since <= current_date - 30
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_unit_vacant = row_count;

  -- Trigger 6: maintenance request raised.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select m.org_id, r.id, 'maintenance_raised',
         'New maintenance request', 'طلب صيانة جديد',
         m.title, m.title,
         'maintenance', m.id,
         'maintenance_raised:' || m.id
    from public.maintenance_requests m
    join public.user_product_roles upr
      on upr.org_id = m.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = m.org_id and r.is_active
   where m.deleted_at is null
     and m.created_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_maintenance = row_count;

  -- Trigger 7: payment received.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select p.org_id, r.id, 'payment_received',
         'Payment received', 'تم استلام دفعة',
         'Receipt ' || p.receipt_number,
         'إيصال ' || p.receipt_number,
         'payment', p.id,
         'payment_received:' || p.id
    from public.payments p
    join public.user_product_roles upr
      on upr.org_id = p.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = p.org_id and r.is_active
   where p.deleted_at is null
     and p.created_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_payment = row_count;

  -- Trigger 8: a current tenant's CR expiring (60 / 30 days), or just lapsed.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select t.org_id, r.id, 'cr_expiring',
         case when t.days_left < 0
              then 'Tenant CR expired'
              else 'Tenant CR expiring ' || app.days_phrase(t.days_left, 'en') end,
         case when t.days_left < 0
              then 'انتهى السجل التجاري للمستأجر'
              else 'السجل التجاري للمستأجر ينتهي ' || app.days_phrase(t.days_left, 'ar') end,
         'The CR of ' || t.name_en || coalesce(' (' || t.cr_number || ')', '')
           || case when t.days_left < 0 then ' expired on ' else ' expires on ' end || t.cr_expiry_date,
         'السجل التجاري لـ ' || coalesce(t.name_ar, t.name_en) || coalesce(' (' || t.cr_number || ')', '')
           || case when t.days_left < 0 then ' انتهى بتاريخ ' else ' ينتهي بتاريخ ' end || t.cr_expiry_date,
         'tenant', t.id,
         'cr_expiring:' || t.id || ':' || t.cr_expiry_date || ':' || t.stage
    from (
      select tn.id, tn.org_id, tn.name_en, tn.name_ar, tn.cr_number, tn.cr_expiry_date,
             (tn.cr_expiry_date - current_date) as days_left,
             case
               when tn.cr_expiry_date < current_date       then 'lapsed'
               when tn.cr_expiry_date - current_date <= 30 then '30d'
               else '60d'
             end as stage
        from public.tenants tn
       where tn.deleted_at is null
         and tn.cr_expiry_date between current_date - 30 and current_date + 60
         and exists (
           select 1 from public.contracts ct
            where ct.tenant_id = tn.id
              and ct.deleted_at is null
              and ct.status in ('active', 'expiring')
         )
    ) t
    join public.user_product_roles upr
      on upr.org_id = t.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = t.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cr_expiring = row_count;

  -- Trigger 9: the municipality licence on a live lease (60 / 30 / lapsed).
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'licence_expiring',
         case when c.days_left < 0
              then 'Shop licence expired'
              else 'Shop licence expiring ' || app.days_phrase(c.days_left, 'en') end,
         case when c.days_left < 0
              then 'انتهت رخصة البلدية للمحل'
              else 'رخصة البلدية للمحل تنتهي ' || app.days_phrase(c.days_left, 'ar') end,
         'The licence' || coalesce(' ' || c.licence_number, '') || ' on contract '
           || c.contract_number
           || case when c.days_left < 0 then ' expired on ' else ' expires on ' end || c.licence_expiry_date,
         'الرخصة' || coalesce(' ' || c.licence_number, '') || ' في العقد ' || c.contract_number
           || case when c.days_left < 0 then ' انتهت بتاريخ ' else ' تنتهي بتاريخ ' end || c.licence_expiry_date,
         'contract', c.id,
         'licence_expiring:' || c.id || ':' || c.licence_expiry_date || ':' || c.stage
    from (
      select ct.id, ct.org_id, ct.contract_number, ct.licence_number, ct.licence_expiry_date,
             (ct.licence_expiry_date - current_date) as days_left,
             case
               when ct.licence_expiry_date < current_date       then 'lapsed'
               when ct.licence_expiry_date - current_date <= 30 then '30d'
               else '60d'
             end as stage
        from public.contracts ct
       where ct.deleted_at is null
         and ct.status in ('active', 'expiring')
         and ct.licence_expiry_date between current_date - 30 and current_date + 60
    ) c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_licence_expiring = row_count;

  -- Trigger 10: a unit's municipality permit (60 / 30 / lapsed).
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select u.org_id, r.id, 'permit_expiring',
         case when u.days_left < 0
              then 'Permit expired'
              else 'Permit expiring ' || app.days_phrase(u.days_left, 'en') end,
         case when u.days_left < 0
              then 'انتهى التصريح'
              else 'التصريح ينتهي ' || app.days_phrase(u.days_left, 'ar') end,
         'The permit' || coalesce(' ' || u.permit_number, '') || ' for ' || u.unit_number
           || case when u.days_left < 0 then ' expired on ' else ' expires on ' end || u.permit_expiry_date,
         'التصريح' || coalesce(' ' || u.permit_number, '') || ' لـ ' || u.unit_number
           || case when u.days_left < 0 then ' انتهى بتاريخ ' else ' ينتهي بتاريخ ' end || u.permit_expiry_date,
         'unit', u.id,
         'permit_expiring:' || u.id || ':' || u.permit_expiry_date || ':' || u.stage
    from (
      select un.id, un.org_id, un.unit_number, un.permit_number, un.permit_expiry_date,
             (un.permit_expiry_date - current_date) as days_left,
             case
               when un.permit_expiry_date < current_date       then 'lapsed'
               when un.permit_expiry_date - current_date <= 30 then '30d'
               else '60d'
             end as stage
        from public.units un
       where un.deleted_at is null
         and un.archived_at is null
         and un.permit_expiry_date between current_date - 30 and current_date + 60
    ) u
    join public.user_product_roles upr
      on upr.org_id = u.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = u.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_permit_expiring = row_count;

  return jsonb_build_object(
    'cheque_due_7', v_cheque_due_7,
    'cheque_due_1', v_cheque_due_1,
    'cheque_bounced', v_cheque_bounced,
    'contract_expiring', v_contract_exp,
    'unit_vacant', v_unit_vacant,
    'maintenance_raised', v_maintenance,
    'payment_received', v_payment,
    'cr_expiring', v_cr_expiring,
    'licence_expiring', v_licence_expiring,
    'permit_expiring', v_permit_expiring,
    'ran_at', now()
  );
end
$fn$;

revoke all on function public.generate_notifications() from public, anon, authenticated;
grant execute on function public.generate_notifications() to service_role;

create or replace function public.refresh_dashboard_metrics(p_org_id uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org record;
  v_count integer := 0;

  v_month_start date := date_trunc('month', current_date)::date;
  v_last_month_start date := (date_trunc('month', current_date) - interval '1 month')::date;

  v_collected_month      bigint;
  v_collected_last_month bigint;
  v_collected_prev_year  bigint;
  v_collected_last_month_to_date bigint;
  v_lm_same_day          date;
  v_outstanding          bigint;
  v_occupied             integer;
  v_total                integer;
  v_due_week_count       integer;
  v_due_week_baisa       bigint;

  v_occupied_prev        integer;
  v_outstanding_prev     bigint;

  v_collections_series jsonb;
  v_occupancy_series   jsonb;
  v_income_by_building jsonb;
  v_due_week_series    jsonb;
begin
  for v_org in
    select o.id from public.organizations o
     where p_org_id is null or o.id = p_org_id
  loop
    select coalesce(sum(amount_baisa), 0) into v_collected_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_month_start
       and received_at <  (v_month_start + interval '1 month');

    select coalesce(sum(amount_baisa), 0) into v_collected_last_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 month')
       and received_at <  v_month_start;

    select coalesce(sum(amount_baisa), 0) into v_collected_prev_year
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 year')
       and received_at <  (v_month_start - interval '1 year' + interval '1 month');

    select coalesce(sum(amount_baisa - amount_paid_baisa), 0) into v_outstanding
      from public.rent_charges
     where org_id = v_org.id and deleted_at is null
       and status in ('due', 'overdue', 'partially_paid');

    -- Occupancy from live units: archived units (0051) and income sources
    -- (0056) are neither stock nor vacancies.
    select count(*) filter (where status = 'occupied'), count(*)
      into v_occupied, v_total
      from public.units
     where org_id = v_org.id and deleted_at is null and archived_at is null
       and not app.is_income_source(type)
       and not exists (select 1 from public.buildings sb where sb.id = units.building_id and sb.kind = 'standalone');

    v_lm_same_day := least(
      v_last_month_start + (current_date - v_month_start),
      v_month_start - 1
    );
    select coalesce(sum(amount_baisa), 0) into v_collected_last_month_to_date
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_last_month_start
       and received_at <  (v_lm_same_day + 1);

    select
      (select count(*) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select count(*) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6),
      (select coalesce(sum(amount_baisa), 0) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select coalesce(sum(amount_baisa - amount_paid_baisa), 0) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6)
      into v_due_week_count, v_due_week_baisa;

    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    expected as (
      select date_trunc('month', due_date)::date as m, sum(amount_baisa) as expected
        from public.rent_charges
       where org_id = v_org.id and deleted_at is null and status <> 'waived'
         and due_date >= (v_month_start - interval '11 months')
       group by 1
    ),
    collected as (
      select date_trunc('month', received_at)::date as m, sum(amount_baisa) as collected
        from public.payments
       where org_id = v_org.id and deleted_at is null
         and received_at >= (v_month_start - interval '11 months')
       group by 1
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(months.m, 'YYYY-MM'),
               'expected_baisa', coalesce(expected.expected, 0),
               'collected_baisa', coalesce(collected.collected, 0)
             ) order by months.m
           ), '[]'::jsonb)
      into v_collections_series
      from months
      left join expected  on expected.m  = months.m
      left join collected on collected.m = months.m;

    -- Occupancy trend (approximated, as 0015 documents): units holding a
    -- contract that overlaps each month, income sources left out.
    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    occ as (
      select months.m,
             (select count(distinct c.unit_id)
                from public.contracts c
                join public.units u on u.id = c.unit_id
               where c.org_id = v_org.id and c.deleted_at is null
                 and not app.is_income_source(u.type)
                 and not exists (select 1 from public.buildings sb where sb.id = u.building_id and sb.kind = 'standalone')
                 and c.start_date <  (months.m + interval '1 month')
                 and c.end_date   >= months.m) as occupied
        from months
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(occ.m, 'YYYY-MM'),
               'occupancy_percent',
                 case when v_total > 0
                      then round(100.0 * least(occ.occupied, v_total) / v_total)
                      else 0 end
             ) order by occ.m
           ), '[]'::jsonb)
      into v_occupancy_series
      from occ;

    select coalesce(jsonb_agg(
             jsonb_build_object(
               'building_id', t.building_id,
               'name_en', b.name_en,
               'name_ar', b.name_ar,
               'collected_baisa', t.collected
             ) order by t.collected desc
           ), '[]'::jsonb)
      into v_income_by_building
      from (
        select u.building_id, sum(p.amount_baisa) as collected
          from public.payments p
          join public.contracts c on c.id = p.contract_id and c.deleted_at is null
          join public.units u     on u.id = c.unit_id     and u.deleted_at is null
         where p.org_id = v_org.id and p.deleted_at is null
           and p.received_at >= (v_month_start - interval '11 months')
         group by u.building_id
      ) t
      join public.buildings b on b.id = t.building_id and b.deleted_at is null;

    with days as (
      select (current_date + gs)::date as d from generate_series(0, 6) gs
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'date', to_char(days.d, 'YYYY-MM-DD'),
               'baisa',
                 coalesce((select sum(amount_baisa) from public.cheques ch
                            where ch.org_id = v_org.id and ch.deleted_at is null
                              and ch.status in ('pending', 'deposited')
                              and ch.due_date = days.d), 0)
               + coalesce((select sum(amount_baisa - amount_paid_baisa) from public.rent_charges rc
                            where rc.org_id = v_org.id and rc.deleted_at is null
                              and rc.status in ('due', 'overdue', 'partially_paid')
                              and rc.due_date = days.d), 0)
             ) order by days.d
           ), '[]'::jsonb)
      into v_due_week_series
      from days;

    select occupied_units, outstanding_baisa
      into v_occupied_prev, v_outstanding_prev
      from public.dashboard_metric_daily
     where org_id = v_org.id and metric_date <= current_date - 28
     order by metric_date desc
     limit 1;

    insert into public.dashboard_metric_daily
      (org_id, metric_date, occupied_units, total_units, outstanding_baisa)
    values
      (v_org.id, current_date, v_occupied, v_total, v_outstanding)
    on conflict (org_id, metric_date) do update
      set occupied_units    = excluded.occupied_units,
          total_units       = excluded.total_units,
          outstanding_baisa = excluded.outstanding_baisa;

    insert into public.dashboard_org_metrics (
      org_id,
      collected_this_month_baisa, collected_last_month_baisa, collected_prev_year_month_baisa,
      collected_last_month_to_date_baisa,
      outstanding_baisa, outstanding_prev_baisa,
      occupied_units, total_units, occupied_units_prev,
      due_week_count, due_week_baisa,
      collections_series, occupancy_series, occupancy_series_approximated,
      income_by_building, due_week_series, refreshed_at
    ) values (
      v_org.id,
      v_collected_month, v_collected_last_month, v_collected_prev_year,
      v_collected_last_month_to_date,
      v_outstanding, v_outstanding_prev,
      v_occupied, v_total, v_occupied_prev,
      v_due_week_count, v_due_week_baisa,
      v_collections_series, v_occupancy_series, true,
      v_income_by_building, v_due_week_series, now()
    )
    on conflict (org_id) do update set
      collected_this_month_baisa      = excluded.collected_this_month_baisa,
      collected_last_month_baisa      = excluded.collected_last_month_baisa,
      collected_prev_year_month_baisa = excluded.collected_prev_year_month_baisa,
      collected_last_month_to_date_baisa = excluded.collected_last_month_to_date_baisa,
      outstanding_baisa               = excluded.outstanding_baisa,
      outstanding_prev_baisa          = excluded.outstanding_prev_baisa,
      occupied_units                  = excluded.occupied_units,
      total_units                     = excluded.total_units,
      occupied_units_prev             = excluded.occupied_units_prev,
      due_week_count                  = excluded.due_week_count,
      due_week_baisa                  = excluded.due_week_baisa,
      collections_series              = excluded.collections_series,
      occupancy_series                = excluded.occupancy_series,
      occupancy_series_approximated   = excluded.occupancy_series_approximated,
      income_by_building              = excluded.income_by_building,
      due_week_series                 = excluded.due_week_series,
      refreshed_at                    = excluded.refreshed_at;

    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.refresh_dashboard_metrics(uuid) from public, anon, authenticated;
grant execute on function public.refresh_dashboard_metrics(uuid) to service_role;

create or replace function public.dashboard_queue_counts()
returns table (
  bounced_cheques    integer,
  overdue_rent       integer,
  ready_to_deposit   integer,
  contracts_expiring integer,
  maintenance_open   integer,
  units_vacant       integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to read the dashboard queue for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null and status = 'bounced'),
    (select count(*)::integer from public.rent_charges
      where org_id = v_org and deleted_at is null and status = 'overdue'),
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null
        and status = 'pending' and due_date <= current_date),
    (select count(*)::integer from public.contracts
      where org_id = v_org and deleted_at is null
        and (status = 'expiring'
             or (status = 'active'
                 and end_date >= current_date
                 and end_date <= current_date + 30))),
    (select count(*)::integer from public.maintenance_requests
      where org_id = v_org and deleted_at is null
        and status in ('open', 'assigned', 'in_progress')),
    (select count(*)::integer from public.units
      where org_id = v_org and deleted_at is null and archived_at is null
        and not app.is_income_source(type)
        and not exists (select 1 from public.buildings sb where sb.id = units.building_id and sb.kind = 'standalone')
        and status = 'vacant' and vacant_since <= current_date - 30);
end
$fn$;

revoke all on function public.dashboard_queue_counts() from public, anon;
grant execute on function public.dashboard_queue_counts() to authenticated, service_role;

-- ===========================================================================
--  4. A whole building's own rent is its yield
-- ===========================================================================
--
-- 0061's yield read only a live contract on the unit. A whole building sold
-- as one property carries its rent roll as an attribute (annual_income_omr:
-- what its tenants pay in a year today), and the listing page and the public
-- site promise a tenanted property's yield. The contract still wins where
-- there is one; the building's own figure is the fallback, read only when it
-- is a plain number.
create or replace function app.listing_yield_percent(p_unit_id uuid, p_price bigint)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case
           when coalesce(p_price, 0) <= 0 then null
           else coalesce(
             (select round(c.rent_baisa * 12 * 100.0 / p_price, 1)
                from public.contracts c
               where c.unit_id = p_unit_id
                 and c.deleted_at is null
                 and c.status in ('active', 'expiring')
                 and c.payment_frequency in ('monthly', 'quarterly', 'semi_annual', 'annual')
               order by c.start_date desc
               limit 1),
             (select round(v.income * 1000 * 100.0 / p_price, 1)
                from public.units u
                cross join lateral (
                  select case
                           when (u.attributes ->> 'annual_income_omr') ~ '^[0-9]+(\.[0-9]+)?$'
                           then (u.attributes ->> 'annual_income_omr')::numeric
                         end as income
                ) v
               where u.id = p_unit_id
                 and u.type = 'building'
                 and v.income > 0)
           )
         end
$fn$;

revoke all on function app.listing_yield_percent(uuid, bigint) from public, anon, authenticated;
grant execute on function app.listing_yield_percent(uuid, bigint) to service_role;

select public.assert_security_invariants();
