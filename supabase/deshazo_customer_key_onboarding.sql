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
grant update (directory_customer_number) on public.customer_api_keys to service_role;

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
