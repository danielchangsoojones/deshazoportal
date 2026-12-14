create or replace function private.set_own_deshazo_quote_branches(codes text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  normalized text[] := private.normalize_deshazo_branches(codes);
  saved text[];
begin
  if not private.can_self_assign_deshazo_quote_branches() then
    raise exception 'Ask a DeShazo manager to assign your quoting branches.' using errcode = '42501';
  end if;

  if cardinality(normalized) = 0 or exists (
    select 1 from unnest(normalized) as requested(code)
    where not exists (
      select 1 from public.list_deshazo_profile_branches() as branch
      where branch.code = requested.code
    )
  ) then
    raise exception 'Select at least one valid quoting branch.' using errcode = '22023';
  end if;

  insert into private.deshazo_quote_user_branches (user_id, branches)
  values (actor, normalized)
  on conflict (user_id) do update set branches = excluded.branches
  returning branches into saved;

  return saved;
end;
$$;

create or replace function public.set_own_deshazo_quote_branches(codes text[])
returns text[]
language sql
security invoker
set search_path = ''
as $$
  select private.set_own_deshazo_quote_branches(codes);
$$;

revoke all on function private.set_own_deshazo_quote_branches(text[]),
  public.set_own_deshazo_quote_branches(text[]) from public, anon, authenticated;
grant execute on function private.set_own_deshazo_quote_branches(text[]),
  public.set_own_deshazo_quote_branches(text[]) to authenticated;

notify pgrst, 'reload schema';
