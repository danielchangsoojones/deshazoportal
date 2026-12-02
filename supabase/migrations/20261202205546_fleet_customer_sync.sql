create table if not exists public.deshazo_customer_directory (
  customer_number text primary key check (btrim(customer_number) <> ''),
  customer_name text not null check (btrim(customer_name) <> ''),
  location_count integer not null check (location_count >= 0),
  crane_count integer not null check (crane_count >= 0),
  work_order_count integer not null check (work_order_count >= 0),
  first_seen_at timestamptz not null,
  updated_at timestamptz not null
);

alter table public.deshazo_customer_directory
  add column if not exists source_customer_id bigint check (source_customer_id > 0),
  add column if not exists in_latest_directory boolean not null default false;
create unique index if not exists deshazo_customer_directory_source_id_idx
  on public.deshazo_customer_directory(source_customer_id) where source_customer_id is not null;

create index if not exists deshazo_customer_directory_first_seen_idx
  on public.deshazo_customer_directory (first_seen_at, customer_number);

alter table public.deshazo_customer_directory enable row level security;
revoke all on public.deshazo_customer_directory from public, anon, authenticated;
grant select, insert, update on public.deshazo_customer_directory to service_role;

create or replace function public.sync_deshazo_customer_directory(
  p_customers jsonb, p_count integer, p_captured_at timestamptz
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  last_capture timestamptz;
  added integer;
  written integer;
  removed integer;
begin
  if p_count is null or p_count <= 0 or p_captured_at is null
     or jsonb_typeof(p_customers) is distinct from 'array'
     or jsonb_array_length(p_customers) <> p_count then
    raise exception 'A complete, nonempty customer directory is required';
  end if;

  -- Serialize directory imports and ignore older snapshots that finish later.
  perform pg_advisory_xact_lock(hashtextextended('deshazo_customer_directory', 0));
  select last_source_updated_at into last_capture
    from public.deshazo_external_sync_checkpoints where sync_name = 'deshazo_customer_directory';
  if p_captured_at <= last_capture then
    return jsonb_build_object('status', 'already_processed', 'count', p_count,
                              'added', 0, 'updated', 0, 'removed', 0);
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_customers) as i(customer_number text, source_customer_id bigint)
    join public.deshazo_customer_directory d using (customer_number)
    where i.source_customer_id <> d.source_customer_id
  ) then
    raise exception 'A customer number now refers to a different upstream ID. Verify the mapping.';
  end if;

  with incoming as materialized (
    select * from jsonb_to_recordset(p_customers) as r(
      customer_number text, customer_name text, location_count integer,
      crane_count integer, work_order_count integer, source_customer_id bigint
    )
  ), changed as (
    insert into public.deshazo_customer_directory as d
      (customer_number, customer_name, location_count, crane_count, work_order_count,
       first_seen_at, updated_at, source_customer_id, in_latest_directory)
    select customer_number, customer_name, location_count, crane_count, work_order_count,
           p_captured_at, p_captured_at, source_customer_id, true from incoming
    on conflict (customer_number) do update set
      customer_name = excluded.customer_name, location_count = excluded.location_count,
      crane_count = excluded.crane_count, work_order_count = excluded.work_order_count,
      updated_at = excluded.updated_at, in_latest_directory = true,
      source_customer_id = coalesce(excluded.source_customer_id, d.source_customer_id)
    where (d.customer_name, d.location_count, d.crane_count, d.work_order_count, d.in_latest_directory, d.source_customer_id)
          is distinct from
          (excluded.customer_name, excluded.location_count, excluded.crane_count, excluded.work_order_count,
           true, coalesce(excluded.source_customer_id, d.source_customer_id))
    returning customer_number
  ), departed as (
    update public.deshazo_customer_directory d
       set in_latest_directory = false, updated_at = p_captured_at
     where d.in_latest_directory
       and not exists (select 1 from incoming i where i.customer_number = d.customer_number)
    returning customer_number
  )
  -- Both queries see the snapshot from before the upsert.
  select count(*) filter (where old.customer_number is null), count(*), (select count(*) from departed)
    into added, written, removed
    from changed left join public.deshazo_customer_directory old using (customer_number);

  insert into public.deshazo_external_sync_checkpoints
    (sync_name, last_successful_sync_at, last_source_updated_at, metadata, updated_at)
  values ('deshazo_customer_directory', now(), p_captured_at,
          jsonb_build_object('count', p_count, 'added', added, 'updated', written - added, 'removed', removed), now())
  on conflict (sync_name) do update set
    last_successful_sync_at = excluded.last_successful_sync_at,
    last_source_updated_at = excluded.last_source_updated_at,
    metadata = excluded.metadata, updated_at = excluded.updated_at;

  return jsonb_build_object('status', 'synced', 'count', p_count,
                            'added', added, 'updated', written - added, 'removed', removed);
end;
$$;

revoke all on function public.sync_deshazo_customer_directory(jsonb, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.sync_deshazo_customer_directory(jsonb, integer, timestamptz)
  to service_role;
-- Keys issued by the nightly job are bound to the directory's stable customer number.
alter table public.deshazo_customer_directory
  add column if not exists key_request_started_at timestamptz;

alter table public.customer_api_keys
  add column if not exists directory_customer_number text
    references public.deshazo_customer_directory(customer_number);
create unique index if not exists customer_api_keys_directory_number_idx
  on public.customer_api_keys(directory_customer_number);

-- Only previously issued portal credentials may authenticate inbound API calls.
alter table public.customer_api_keys
  add column if not exists sync_only boolean not null default false;
alter table public.customer_api_keys drop constraint if exists customer_api_keys_customer_name_key;
create unique index if not exists customer_api_keys_unlinked_name_idx
  on public.customer_api_keys(customer_name) where directory_customer_number is null;

alter table public.deshazo_external_work_orders add column if not exists directory_customer_number text;
alter table public.deshazo_external_inspection_reports add column if not exists directory_customer_number text;

create or replace function public.link_deshazo_customer_key(
  p_key_id text, p_api_key text, p_customer_number text
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.customer_api_keys k set directory_customer_number = p_customer_number
    where k.id = p_key_id::uuid and k.api_key = p_api_key
      and (k.directory_customer_number is null or k.directory_customer_number = p_customer_number)
      and exists (select 1 from public.deshazo_customer_directory d
                  where d.customer_number = p_customer_number and d.in_latest_directory);
  return found;
end;
$$;
revoke all on function public.link_deshazo_customer_key(text, text, text) from public, anon, authenticated;
grant execute on function public.link_deshazo_customer_key(text, text, text) to service_role;

create or replace view public.deshazo_customers_pending_key
with (security_invoker = true) as
with directory as (
  select d.*, lower(regexp_replace(translate(btrim(d.customer_name), '.,', ''), '\s+', ' ', 'g')) as sync_name
  from public.deshazo_customer_directory d
), names as (
  select sync_name, count(*) as customer_count from directory group by sync_name
)
select d.customer_number, d.customer_name, d.key_request_started_at,
  (names.customer_count > 1 or exists (
    select 1 from public.customer_api_keys k
    where lower(regexp_replace(translate(btrim(k.customer_name), '.,', ''), '\s+', ' ', 'g')) = d.sync_name
  )) as name_conflict
from directory d join names using (sync_name)
where d.in_latest_directory
  and not exists (select 1 from public.customer_api_keys k where k.directory_customer_number = d.customer_number);

revoke all on public.deshazo_customers_pending_key from public, anon, authenticated;
grant select on public.deshazo_customers_pending_key to service_role;

create table if not exists public.deshazo_sync_leases (
  job_name text primary key,
  owner uuid not null,
  expires_at timestamptz not null
);
alter table public.deshazo_sync_leases enable row level security;
revoke all on public.deshazo_sync_leases from public, anon, authenticated;
grant select, insert, update, delete on public.deshazo_sync_leases to service_role;

create or replace function public.manage_deshazo_sync_lease(p_job text, p_owner uuid, p_action text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_action = 'acquire' then
    insert into public.deshazo_sync_leases as lease (job_name, owner, expires_at)
      values (p_job, p_owner, clock_timestamp() + interval '5 minutes')
      on conflict (job_name) do update set owner = excluded.owner, expires_at = excluded.expires_at
        where lease.expires_at <= clock_timestamp() or lease.owner = excluded.owner;
  elsif p_action = 'renew' then
    update public.deshazo_sync_leases set expires_at = clock_timestamp() + interval '5 minutes'
      where job_name = p_job and owner = p_owner and expires_at > clock_timestamp();
  elsif p_action = 'release' then
    delete from public.deshazo_sync_leases where job_name = p_job and owner = p_owner;
  else
    raise exception 'Unknown lease action';
  end if;
  return found;
end;
$$;
revoke all on function public.manage_deshazo_sync_lease(text, uuid, text) from public, anon, authenticated;
grant execute on function public.manage_deshazo_sync_lease(text, uuid, text) to service_role;
