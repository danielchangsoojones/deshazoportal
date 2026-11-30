-- Keys issued by the nightly job are bound to the directory's stable customer number.
alter table public.deshazo_customer_directory
  add column if not exists key_request_started_at timestamptz;

alter table public.customer_api_keys
  add column if not exists directory_customer_number text
    references public.deshazo_customer_directory(customer_number);
create unique index if not exists customer_api_keys_directory_number_idx
  on public.customer_api_keys(directory_customer_number);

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
where d.first_seen_at > (select min(first_seen_at) from public.deshazo_customer_directory)
  and not exists (select 1 from public.customer_api_keys k where k.directory_customer_number = d.customer_number);

revoke all on public.deshazo_customers_pending_key from public, anon, authenticated;
grant select on public.deshazo_customers_pending_key to service_role;
