create table if not exists public.deshazo_customer_directory (
  customer_number text primary key check (btrim(customer_number) <> ''),
  customer_name text not null check (btrim(customer_name) <> ''),
  location_count integer not null check (location_count >= 0),
  crane_count integer not null check (crane_count >= 0),
  work_order_count integer not null check (work_order_count >= 0),
  first_seen_at timestamptz not null,
  updated_at timestamptz not null
);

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
                              'added', 0, 'updated', 0);
  end if;

  with incoming as materialized (
    select * from jsonb_to_recordset(p_customers) as r(
      customer_number text, customer_name text, location_count integer,
      crane_count integer, work_order_count integer
    )
  ), changed as (
    insert into public.deshazo_customer_directory as d
      (customer_number, customer_name, location_count, crane_count, work_order_count,
       first_seen_at, updated_at)
    select customer_number, customer_name, location_count, crane_count, work_order_count,
           p_captured_at, p_captured_at from incoming
    on conflict (customer_number) do update set
      customer_name = excluded.customer_name, location_count = excluded.location_count,
      crane_count = excluded.crane_count, work_order_count = excluded.work_order_count,
      updated_at = excluded.updated_at
    where (d.customer_name, d.location_count, d.crane_count, d.work_order_count)
          is distinct from
          (excluded.customer_name, excluded.location_count, excluded.crane_count, excluded.work_order_count)
    returning customer_number
  )
  -- Both queries see the snapshot from before the upsert.
  select count(*) filter (where old.customer_number is null), count(*)
    into added, written
    from changed left join public.deshazo_customer_directory old using (customer_number);

  insert into public.deshazo_external_sync_checkpoints
    (sync_name, last_successful_sync_at, last_source_updated_at, metadata, updated_at)
  values ('deshazo_customer_directory', now(), p_captured_at,
          jsonb_build_object('count', p_count, 'added', added, 'updated', written - added), now())
  on conflict (sync_name) do update set
    last_successful_sync_at = excluded.last_successful_sync_at,
    last_source_updated_at = excluded.last_source_updated_at,
    metadata = excluded.metadata, updated_at = excluded.updated_at;

  return jsonb_build_object('status', 'synced', 'count', p_count,
                            'added', added, 'updated', written - added);
end;
$$;

revoke all on function public.sync_deshazo_customer_directory(jsonb, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.sync_deshazo_customer_directory(jsonb, integer, timestamptz)
  to service_role;
