-- Precomputed Open Risk / Asset Fleet summaries.
--
-- Why: the portal used to read public.deshazo_open_risk_asset_summaries in pages
-- of 100 rows. Every page re-ran the whole view (latest inspection per D# plus
-- issue counts over 9.5M inspection points), so Wabash's 1,547 assets cost 16
-- sequential requests of 0.45-1.7 s each. These tables hold one row per asset,
-- already counted and already mapped to a canonical location, so the portal can
-- ask for exactly one page of 24 cards in a single cheap call.
--
-- Freshness: a pg_cron job recomputes only the customers whose work orders or
-- inspection reports changed since the last run (the external sync bumps
-- deshazo_external_inspection_reports.updated_at before and after it rewrites a
-- work order's report rows). A daily full refresh also removes customers and
-- assets whose source rows were deleted. Data is usually at most ~10 minutes
-- old; right after the nightly sync the run that refreshes nearly every
-- customer can take a few minutes.
--
-- Access: the authenticated role can already read every source table
-- (policies are `using (true)`), so these tables grant the same read access and
-- no more. Scoping users to their own customer needs a user -> customer mapping
-- that does not exist yet; when it does, tighten the policies below.

create schema if not exists open_risk_private;
revoke all on schema open_risk_private from public, anon;
grant usage on schema open_risk_private to authenticated;

-- Mirrors normalizeLocationValue() in src/lib/portalLocations.ts.
create or replace function open_risk_private.location_key(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $fn$
  select trim(both '_' from regexp_replace(lower(coalesce(value, '')), '[^a-z0-9]+', '_', 'g'));
$fn$;

-- Mirrors getWabashReportingLocationOverride() in src/lib/wabashReportingOverrides.ts.
-- Keep the two lists in step; tests/openRiskSqlParity.test.mjs checks that they match.
create or replace function open_risk_private.wabash_reporting_location(
  p_customer text,
  p_unit_id text,
  p_work_order_id bigint,
  p_job_no text
)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $fn$
  select case
    when regexp_replace(lower(coalesce(p_customer, '')), '[^a-z0-9]+', '', 'g') in ('', 'wabash')
      and (
        upper(trim(coalesce(p_unit_id, ''))) = any (array['D567216', 'D567217', 'D567218', 'D567219'])
        or p_work_order_id = any (array[61077, 69702, 71785]::bigint[])
        or trim(coalesce(p_job_no, '')) = any (array['0265909', '0273329', '0275240'])
      )
    then 'Phoenix, AZ'
  end;
$fn$;

create table if not exists open_risk_private.customer_locations (
  customer text not null,
  location_value text not null,
  location_label text not null,
  primary key (customer, location_value)
);

create table if not exists open_risk_private.location_aliases (
  customer text not null,
  alias_key text not null,
  location_value text not null,
  primary key (customer, alias_key)
);

create table if not exists open_risk_private.asset_summaries (
  customer text not null,
  unit_id text not null,
  unit_name text not null,
  location_value text,
  location_label text not null default '',
  interior_location text not null default '',
  inspection_date date,
  safety_issue_count integer not null default 0,
  monitor_issue_count integer not null default 0,
  total_issue_count integer generated always as (safety_issue_count + monitor_issue_count) stored,
  primary key (customer, unit_id)
);

-- Serves the default Open Risk ordering: most open items first.
create index if not exists asset_summaries_customer_rank_idx
  on open_risk_private.asset_summaries (customer, total_issue_count desc, unit_id);

create table if not exists open_risk_private.refresh_state (
  id boolean primary key default true check (id),
  last_incremental_at timestamptz,
  last_full_at timestamptz,
  last_customer_count integer
);

-- Change detection for the incremental refresh.
create index if not exists deshazo_external_work_orders_updated_at_idx
  on public.deshazo_external_work_orders (updated_at);
create index if not exists deshazo_external_inspection_reports_updated_at_idx
  on public.deshazo_external_inspection_reports (updated_at);

-- Rebuilds one customer's rows. p_customer is the portal filter key:
-- lower(trim(coalesce(customer, bill_to_name, ''))) for assets, matching the
-- original deshazo_open_risk_latest_assets view.
create or replace function open_risk_private.refresh_customer(p_customer text)
returns integer
language plpgsql
set search_path = ''
as $fn$
declare
  v_rows integer;
begin
  delete from open_risk_private.asset_summaries where customer = p_customer;
  delete from open_risk_private.location_aliases where customer = p_customer;
  delete from open_risk_private.customer_locations where customer = p_customer;

  -- Location options, as get_deshazo_customer_locations() and
  -- getCustomerLocationLookup() build them. Where the same location is spelled
  -- several ways, the most used spelling wins.
  insert into open_risk_private.customer_locations (customer, location_value, location_label)
  with location_rows as (
    select coalesce(
      nullif(trim(concat_ws(', ',
        nullif(trim(w.raw_payload -> 'customerLocation' ->> 'shipToCity'), ''),
        nullif(trim(w.raw_payload -> 'customerLocation' ->> 'shipToState'), '')
      )), ''),
      nullif(trim(w.customer_location_name), ''),
      nullif(trim(w.service_location_name), '')
    ) as label
    from public.deshazo_external_work_orders w
    where lower(trim(w.customer)) = p_customer
  ), labels as (
    select open_risk_private.location_key(label) as location_value, label, count(*) as uses
    from location_rows
    where open_risk_private.location_key(label) <> ''
    group by 1, 2
    union all
    select 'phoenix_az', 'Phoenix, AZ', 9223372036854775807
    where p_customer = 'wabash'
  )
  select distinct on (location_value) p_customer, location_value, label
  from labels
  order by location_value, uses desc, label;

  -- Every spelling a work order uses for a location (city/state label, city,
  -- customer location name, service location name) points at its option. The
  -- client took the first match in arbitrary row order; here a key that is
  -- itself an option keeps its own option, then label > city > names.
  insert into open_risk_private.location_aliases (customer, alias_key, location_value)
  with location_rows as (
    select
      coalesce(
        nullif(trim(concat_ws(', ',
          nullif(trim(w.raw_payload -> 'customerLocation' ->> 'shipToCity'), ''),
          nullif(trim(w.raw_payload -> 'customerLocation' ->> 'shipToState'), '')
        )), ''),
        nullif(trim(w.customer_location_name), ''),
        nullif(trim(w.service_location_name), '')
      ) as label,
      nullif(trim(w.raw_payload -> 'customerLocation' ->> 'shipToCity'), '') as city_label,
      nullif(trim(w.customer_location_name), '') as customer_location_name,
      nullif(trim(w.service_location_name), '') as service_location_name
    from public.deshazo_external_work_orders w
    where lower(trim(w.customer)) = p_customer
  ), candidates as (
    select
      open_risk_private.location_key(a.alias) as alias_key,
      open_risk_private.location_key(r.label) as location_value,
      a.priority
    from location_rows r
    cross join lateral (values
      (r.label, 1),
      (r.city_label, 2),
      (r.customer_location_name, 3),
      (r.service_location_name, 4)
    ) as a(alias, priority)
    where open_risk_private.location_key(r.label) <> ''
    union all
    select open_risk_private.location_key(v.alias), 'phoenix_az', 5
    from (values ('Phoenix, AZ'), ('Phoenix')) as v(alias)
    where p_customer = 'wabash'
  )
  select distinct on (alias_key) p_customer, alias_key, location_value
  from candidates
  where alias_key <> ''
  order by alias_key, (alias_key = location_value) desc, priority, location_value;

  -- One row per D#: its latest inspection (same ordering as the original view)
  -- and that inspection's open safety / monitor items.
  insert into open_risk_private.asset_summaries (
    customer, unit_id, unit_name, location_value, location_label,
    interior_location, inspection_date, safety_issue_count, monitor_issue_count
  )
  with latest as materialized (
    select distinct on (upper(trim(c.contact_code)))
      upper(trim(c.contact_code)) as unit_id,
      concat_ws(' ', upper(trim(c.contact_code)), nullif(trim(c.description), '')) as unit_name,
      coalesce(
        open_risk_private.wabash_reporting_location(p_customer, upper(trim(c.contact_code)), w.work_order_id, w.job_no),
        nullif(trim(w.customer_location_name), ''),
        nullif(trim(w.service_location_name), ''),
        ''
      ) as reporting_location,
      coalesce(nullif(trim(c.location), ''), '') as interior_location,
      i.id as inspection_row_id,
      i.inspection_date
    from public.deshazo_external_work_orders w
    join public.deshazo_external_report_cranes c on c.work_order_id = w.work_order_id
    join public.deshazo_external_report_inspections i on i.crane_row_id = c.id
    where lower(trim(coalesce(w.customer, w.bill_to_name, ''))) = p_customer
      and nullif(trim(c.contact_code), '') is not null
    order by upper(trim(c.contact_code)), i.inspection_date desc nulls last, i.completed_at desc nulls last, i.id desc
  ), located as (
    select
      l.*,
      coalesce(a.location_value, nullif(open_risk_private.location_key(l.reporting_location), '')) as location_value
    from latest l
    left join open_risk_private.location_aliases a
      on a.customer = p_customer
     and a.alias_key = open_risk_private.location_key(l.reporting_location)
  )
  select
    p_customer,
    x.unit_id,
    x.unit_name,
    x.location_value,
    coalesce(cl.location_label, trim(x.reporting_location)),
    x.interior_location,
    x.inspection_date,
    ic.safety_issue_count,
    ic.monitor_issue_count
  from located x
  left join open_risk_private.customer_locations cl
    on cl.customer = p_customer
   and cl.location_value = x.location_value
  -- LATERAL keeps this an indexed lookup per latest inspection. As a joined
  -- aggregate, the planner hash-joins the whole points index instead, reading
  -- pages across the 5.6 GB points table.
  cross join lateral (
    select
      count(*) filter (where upper(trim(p.condition)) in ('REPAIR', 'DO NOT OPERATE / SAFETY'))::integer as safety_issue_count,
      count(*) filter (where upper(trim(p.condition)) = 'MONITOR')::integer as monitor_issue_count
    from public.deshazo_external_report_sections s
    join public.deshazo_external_report_points p on p.section_row_id = s.id
      and upper(trim(p.condition)) in ('REPAIR', 'MONITOR', 'DO NOT OPERATE / SAFETY')
    where s.inspection_row_id = x.inspection_row_id
  ) ic;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$fn$;

-- Refreshes changed customers (or all of them when p_full). Runs as one
-- transaction, so readers keep seeing the previous rows until it commits.
create or replace function open_risk_private.refresh_asset_summaries(p_full boolean default false)
returns jsonb
language plpgsql
set search_path = ''
as $fn$
declare
  v_started timestamptz := clock_timestamp();
  v_since timestamptz;
  v_cutoff timestamptz;
  v_full boolean;
  v_customer text;
  v_customers integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('open_risk_private.refresh_asset_summaries')) then
    return jsonb_build_object('skipped', true, 'reason', 'another refresh is running');
  end if;

  select last_incremental_at into v_since from open_risk_private.refresh_state where id;
  v_full := p_full or v_since is null;
  -- Overlap the previous window: a sync transaction that started before the
  -- last refresh can commit after it with an earlier updated_at.
  v_cutoff := v_since - interval '15 minutes';

  for v_customer in
    select w.customer_key
    from (
      select lower(trim(coalesce(w.customer, w.bill_to_name, ''))) as customer_key
      from public.deshazo_external_work_orders w
      where v_full
      union
      select lower(trim(coalesce(w.customer, w.bill_to_name, '')))
      from public.deshazo_external_work_orders w
      where not v_full and w.updated_at >= v_cutoff
      union
      select lower(trim(coalesce(w.customer, w.bill_to_name, '')))
      from public.deshazo_external_inspection_reports r
      join public.deshazo_external_work_orders w on w.work_order_id = r.work_order_id
      where not v_full and r.updated_at >= v_cutoff
    ) w
    where w.customer_key <> ''
  loop
    perform open_risk_private.refresh_customer(v_customer);
    v_customers := v_customers + 1;
  end loop;

  if v_full then
    delete from open_risk_private.asset_summaries s
    where not exists (
      select 1 from public.deshazo_external_work_orders w
      where lower(trim(coalesce(w.customer, w.bill_to_name, ''))) = s.customer
    );
    delete from open_risk_private.customer_locations l
    where not exists (select 1 from public.deshazo_external_work_orders w where lower(trim(w.customer)) = l.customer)
      and l.customer <> 'wabash';
    delete from open_risk_private.location_aliases a
    where not exists (select 1 from public.deshazo_external_work_orders w where lower(trim(w.customer)) = a.customer)
      and a.customer <> 'wabash';
  end if;

  insert into open_risk_private.refresh_state (id, last_incremental_at, last_full_at, last_customer_count)
  values (true, v_started, case when v_full then v_started end, v_customers)
  on conflict (id) do update
    set last_incremental_at = excluded.last_incremental_at,
        last_full_at = coalesce(excluded.last_full_at, open_risk_private.refresh_state.last_full_at),
        last_customer_count = excluded.last_customer_count;

  return jsonb_build_object(
    'full', v_full,
    'customers', v_customers,
    'seconds', round(extract(epoch from clock_timestamp() - v_started)::numeric, 2)
  );
end;
$fn$;

-- One page of Open Risk / Asset Fleet cards plus the totals and area options
-- for the current filters. Filtering mirrors matchesLocations() and
-- matchesAreas() in src/lib/deshazoOpenRiskSupabase.ts. refreshed_at is null
-- until the first refresh, which tells the client to use its legacy path.
create or replace function public.get_open_risk_assets_page(
  p_customer text,
  p_locations text[] default '{}',
  p_areas text[] default '{}',
  p_page integer default 0,
  p_page_size integer default 24
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $fn$
  with params as (
    select
      lower(trim(coalesce(p_customer, ''))) as customer,
      least(greatest(coalesce(p_page, 0), 0), 100000) as page,
      least(greatest(coalesce(p_page_size, 24), 1), 100) as page_size,
      coalesce((select array_agg(trim(l)) from unnest(p_locations) as l where trim(l) <> ''), '{}'::text[]) as locations,
      coalesce((select array_agg(lower(trim(a))) from unnest(p_areas) as a where trim(a) <> ''), '{}'::text[]) as areas
  ), location_matched as (
    select s.*
    from open_risk_private.asset_summaries s
    cross join params p
    where s.customer = p.customer
      and (
        cardinality(p.locations) = 0
        or exists (
          select 1
          from unnest(p.locations) as loc(value)
          where coalesce(s.location_value, '') = loc.value
             or strpos(coalesce(s.location_value, ''), regexp_replace(loc.value, '_([a-z]{2})$', '')) > 0
        )
      )
  ), filtered as (
    select m.*
    from location_matched m
    cross join params p
    where cardinality(p.areas) = 0 or lower(m.interior_location) = any (p.areas)
  ), page_rows as (
    select f.*
    from filtered f
    order by f.total_issue_count desc, f.unit_id
    limit (select page_size from params)
    offset (select page * page_size from params)
  )
  select jsonb_build_object(
    'units', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unit_id', r.unit_id,
        'unit_name', r.unit_name,
        'warehouse_location', r.location_label,
        'location_value', r.location_value,
        'interior_location', r.interior_location,
        'inspection_date', r.inspection_date,
        'safety_issue_count', r.safety_issue_count,
        'monitor_issue_count', r.monitor_issue_count
      ) order by r.total_issue_count desc, r.unit_id)
      from page_rows r
    ), '[]'::jsonb),
    'total_unit_count', (select count(*) from filtered),
    'total_safety_issues', (select coalesce(sum(safety_issue_count), 0) from filtered),
    'total_monitor_issues', (select coalesce(sum(monitor_issue_count), 0) from filtered),
    'area_options', coalesce((
      select jsonb_agg(distinct m.interior_location)
      from location_matched m
      where m.interior_location <> ''
    ), '[]'::jsonb),
    'page', (select page from params),
    'page_size', (select page_size from params),
    'refreshed_at', (select last_incremental_at from open_risk_private.refresh_state where id)
  );
$fn$;

-- Per-location asset and issue counts for the Asset Fleet page. Includes every
-- known customer location, even with zero assets, plus locations that only
-- appear on assets (same as getSupabaseAssetFleetServiced()).
create or replace function public.get_asset_fleet_locations(p_customer text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $fn$
  with params as (
    select lower(trim(coalesce(p_customer, ''))) as customer
  ), counts as (
    select
      s.location_value,
      min(s.location_label) as location_label,
      count(*)::integer as total_units,
      sum(s.safety_issue_count)::integer as safety_issue_count,
      sum(s.monitor_issue_count)::integer as monitor_issue_count
    from open_risk_private.asset_summaries s
    join params p on s.customer = p.customer
    where s.location_value is not null
    group by s.location_value
  ), known as (
    select l.location_value, l.location_label
    from open_risk_private.customer_locations l
    join params p on l.customer = p.customer
  ), merged as (
    select
      coalesce(k.location_value, c.location_value) as location_value,
      coalesce(k.location_label, c.location_label) as location_label,
      coalesce(c.total_units, 0) as total_units,
      coalesce(c.safety_issue_count, 0) as safety_issue_count,
      coalesce(c.monitor_issue_count, 0) as monitor_issue_count
    from known k
    full join counts c on c.location_value = k.location_value
  )
  select jsonb_build_object(
    'locations', coalesce((select jsonb_agg(to_jsonb(m) order by m.location_label) from merged m), '[]'::jsonb),
    'refreshed_at', (select last_incremental_at from open_risk_private.refresh_state where id)
  );
$fn$;

alter table open_risk_private.asset_summaries enable row level security;
alter table open_risk_private.customer_locations enable row level security;
alter table open_risk_private.location_aliases enable row level security;
alter table open_risk_private.refresh_state enable row level security;

drop policy if exists "Authenticated users can read open risk asset summaries" on open_risk_private.asset_summaries;
create policy "Authenticated users can read open risk asset summaries"
  on open_risk_private.asset_summaries for select to authenticated using (true);

drop policy if exists "Authenticated users can read open risk customer locations" on open_risk_private.customer_locations;
create policy "Authenticated users can read open risk customer locations"
  on open_risk_private.customer_locations for select to authenticated using (true);

drop policy if exists "Authenticated users can read open risk refresh state" on open_risk_private.refresh_state;
create policy "Authenticated users can read open risk refresh state"
  on open_risk_private.refresh_state for select to authenticated using (true);

revoke all on all tables in schema open_risk_private from public, anon, authenticated;
grant select on open_risk_private.asset_summaries to authenticated;
grant select on open_risk_private.customer_locations to authenticated;
grant select on open_risk_private.refresh_state to authenticated;

revoke all on all functions in schema open_risk_private from public, anon, authenticated;

revoke all on function public.get_open_risk_assets_page(text, text[], text[], integer, integer) from public, anon;
grant execute on function public.get_open_risk_assets_page(text, text[], text[], integer, integer) to authenticated;
revoke all on function public.get_asset_fleet_locations(text) from public, anon;
grant execute on function public.get_asset_fleet_locations(text) to authenticated;

-- No initial population here: a full refresh covers ~2,900 customer keys and
-- takes minutes. The first scheduled run sees no refresh_state row and does a
-- full refresh. Until then the RPCs return refreshed_at = null and the portal
-- keeps using its legacy loader. To populate immediately after deploying, run:
--   select open_risk_private.refresh_asset_summaries(true);

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'refresh-deshazo-open-risk-summaries',
  '4,14,24,34,44,54 * * * *',
  'select open_risk_private.refresh_asset_summaries()'
);
select cron.schedule(
  'full-refresh-deshazo-open-risk-summaries',
  '15 11 * * *',
  'select open_risk_private.refresh_asset_summaries(true)'
);
