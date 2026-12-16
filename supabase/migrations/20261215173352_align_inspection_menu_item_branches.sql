-- Match the branch assignments used by the quote editor and profile.
create or replace function public.current_user_branches()
returns text[]
language sql
stable
set search_path = ''
as $$
  select case
    when (select auth.uid()) is null then '{}'::text[]
    else public.get_deshazo_quote_branches((select auth.uid()))
  end;
$$;

revoke execute on function public.current_user_branches() from public, anon;
grant execute on function public.current_user_branches() to authenticated;

create or replace function private.set_editable_inspection_menu_item_branches()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(coalesce(new.branches, '{}'::text[])) = 0 then
    new.branches := private.deshazo_branches_for_user(new.user_id);
  end if;
  return new;
end;
$$;

revoke execute on function private.set_editable_inspection_menu_item_branches() from public, anon, authenticated;
