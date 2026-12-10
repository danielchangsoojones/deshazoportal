create or replace function public.list_deshazo_profile_branches()
returns table (code text, name text)
language sql
stable
security invoker
set search_path = ''
as $$
  with locations as (
    select btrim(service_location_name) as label, count(*) as occurrences
    from public.deshazo_external_work_orders
    where service_location_name is not null
    group by btrim(service_location_name)
  ),
  parsed as (
    select lpad(coalesce(parts[1], parts[2]), 3, '0') as code, btrim(parts[3], ' -–:') as name, occurrences
    from locations
    cross join lateral regexp_match(label, '^(?:branch[[:space:]]+([0-9]{1,3})|([0-9]{3}))(?=$|[[:space:]–:-])(.*)$', 'i') as matched(parts)
  )
  select distinct on (code) code, name
  from parsed
  where code is not null
  order by code, (name <> '') desc, occurrences desc, name;
$$;

revoke all on function public.list_deshazo_profile_branches() from public, anon;
grant execute on function public.list_deshazo_profile_branches() to authenticated;
notify pgrst, 'reload schema';
