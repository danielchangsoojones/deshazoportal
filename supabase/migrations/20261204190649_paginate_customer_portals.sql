create view public.deshazo_customer_portals
with (security_invoker = true)
as
select distinct slug
from (
  select trim(both '-' from regexp_replace(lower(customer), '[^a-z0-9-]+', '-', 'g')) as slug
  from (
    select customer from public.deshazo_external_work_orders where customer is not null
    union
    select customer from public.deshazo_external_sync_checkpoints where customer is not null
    union
    select customer from public.deshazo_external_sync_runs where customer is not null
  ) as sources
) as customers
where slug not in ('', 'legacy');

revoke all on public.deshazo_customer_portals from public, anon;
grant select on public.deshazo_customer_portals to authenticated;
