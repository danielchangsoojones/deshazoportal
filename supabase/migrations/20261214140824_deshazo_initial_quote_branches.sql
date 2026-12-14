create function private.can_self_assign_deshazo_quote_branches()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    private.get_own_deshazo_quote_role() = 'manager'
    or exists (
      select 1 from auth.users account
      where account.id = auth.uid()
        and account.email_confirmed_at is not null
        and lower(split_part(account.email, '@', 2)) = 'deshazo.com'
    )
  );
$$;

create function public.can_self_assign_deshazo_quote_branches()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.can_self_assign_deshazo_quote_branches();
$$;

create function private.add_own_initial_deshazo_quote_branches(codes text[])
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

  insert into private.deshazo_quote_user_branches as assignment (user_id, branches)
  values (actor, normalized)
  on conflict (user_id) do update set branches = excluded.branches
  where cardinality(assignment.branches) = 0
  returning branches into saved;

  if saved is null then
    saved := private.deshazo_branches_for_user(actor);
    if not (saved @> normalized and normalized @> saved) then
      raise exception 'Branches are already assigned. Ask a manager to change them.' using errcode = '42501';
    end if;
  end if;

  return saved;
end;
$$;

create function public.add_own_initial_deshazo_quote_branches(codes text[])
returns text[]
language sql
security invoker
set search_path = ''
as $$
  select private.add_own_initial_deshazo_quote_branches(codes);
$$;

revoke all on function private.can_self_assign_deshazo_quote_branches(),
  public.can_self_assign_deshazo_quote_branches(),
  private.add_own_initial_deshazo_quote_branches(text[]),
  public.add_own_initial_deshazo_quote_branches(text[]) from public, anon, authenticated;
grant execute on function private.can_self_assign_deshazo_quote_branches(),
  public.can_self_assign_deshazo_quote_branches(),
  private.add_own_initial_deshazo_quote_branches(text[]),
  public.add_own_initial_deshazo_quote_branches(text[]) to authenticated;

notify pgrst, 'reload schema';
