create schema if not exists private;

create or replace function private.save_own_deshazo_profile_branches(
  profile_name text,
  profile_email text,
  profile_phone text,
  branch_codes text[]
)
returns public.user_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  saved_profile public.user_profiles;
  normalized_branches text[];
begin
  if current_user_id is null then
    raise exception 'Sign in to edit your profile.' using errcode = '42501';
  end if;

  select coalesce(array_agg(code order by first_position), '{}'::text[])
  into normalized_branches
  from (
    select btrim(value) as code, min(position) as first_position
    from unnest(branch_codes) with ordinality as codes(value, position)
    where btrim(value) <> ''
    group by btrim(value)
  ) as distinct_codes;

  insert into public.user_profiles (user_id, name, email, phone)
  values (current_user_id, btrim(profile_name), btrim(profile_email), btrim(profile_phone))
  on conflict (user_id) do update
    set name = excluded.name, email = excluded.email, phone = excluded.phone
  returning * into saved_profile;

  insert into public.user_tags (user_id, tag, deshazo_branches)
  values (current_user_id, 'normal', normalized_branches)
  on conflict (user_id) do update
    set deshazo_branches = excluded.deshazo_branches;

  return saved_profile;
end;
$$;

revoke all on function private.save_own_deshazo_profile_branches(text, text, text, text[]) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.save_own_deshazo_profile_branches(text, text, text, text[]) to authenticated;

create or replace function public.save_own_deshazo_profile_branches(
  profile_name text,
  profile_email text,
  profile_phone text,
  branch_codes text[]
)
returns public.user_profiles
language sql
security invoker
set search_path = ''
as $$
  select private.save_own_deshazo_profile_branches(profile_name, profile_email, profile_phone, branch_codes);
$$;

revoke all on function public.save_own_deshazo_profile_branches(text, text, text, text[]) from public, anon;
grant execute on function public.save_own_deshazo_profile_branches(text, text, text, text[]) to authenticated;
notify pgrst, 'reload schema';
