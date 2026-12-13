create schema if not exists private;

-- Accounts without an explicit role are employees, including new signups.
create table private.deshazo_quote_user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('employee', 'manager'))
);

alter table private.deshazo_quote_user_roles enable row level security;
revoke all on private.deshazo_quote_user_roles from public, anon, authenticated;

create function private.seed_deshazo_quote_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.deshazo_quote_user_roles (user_id, role)
  values (new.id, 'manager')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke all on function private.seed_deshazo_quote_manager() from public, anon, authenticated;

create trigger seed_deshazo_quote_manager_after_signup
after insert on auth.users
for each row
when (
  new.email_confirmed_at is not null
  and lower(new.email) in ('danieljones@blockstampsf.com', 'aher604@gmail.com')
)
execute function private.seed_deshazo_quote_manager();

create trigger seed_deshazo_quote_manager_after_confirmation
after update of email_confirmed_at on auth.users
for each row
when (
  old.email_confirmed_at is null and new.email_confirmed_at is not null
  and lower(new.email) in ('danieljones@blockstampsf.com', 'aher604@gmail.com')
)
execute function private.seed_deshazo_quote_manager();

insert into private.deshazo_quote_user_roles (user_id, role)
select id, 'manager'
from auth.users
where email_confirmed_at is not null
  and lower(email) in ('danieljones@blockstampsf.com', 'aher604@gmail.com')
on conflict (user_id) do nothing;

create function private.get_own_deshazo_quote_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when auth.uid() is not null then coalesce(
    (select role from private.deshazo_quote_user_roles where user_id = auth.uid()),
    'employee'
  ) end;
$$;

create function private.list_deshazo_quote_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can view portal users.' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', account.id,
        'name', coalesce(nullif(btrim(profile.name), ''), nullif(btrim(account.raw_user_meta_data ->> 'full_name'), '')),
        'email', account.email,
        'role', coalesce(assigned.role, 'employee')
      ) order by lower(account.email) nulls last, account.id
    ), '[]'::jsonb)
    from auth.users account
    left join private.deshazo_quote_user_roles assigned on assigned.user_id = account.id
    left join public.user_profiles profile on profile.user_id = account.id
  );
end;
$$;

create function private.set_deshazo_quote_user_role(target_user_id uuid, new_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialize role changes so a concurrent demotion takes effect before the next authorization check.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('deshazo_quote_user_role_change', 0));

  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can change roles.' using errcode = '42501';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'Ask another manager to change your role.' using errcode = '42501';
  end if;
  if new_role is null or new_role not in ('employee', 'manager') then
    raise exception 'Choose Employee or Manager.' using errcode = '22023';
  end if;

  insert into private.deshazo_quote_user_roles (user_id, role)
  values (target_user_id, new_role)
  on conflict (user_id) do update set role = excluded.role;
  return new_role;
end;
$$;

create function public.get_own_deshazo_quote_role()
returns text
language sql
stable
security invoker
set search_path = ''
as $$ select private.get_own_deshazo_quote_role(); $$;

create function public.list_deshazo_quote_users()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.list_deshazo_quote_users(); $$;

create function public.set_deshazo_quote_user_role(target_user_id uuid, new_role text)
returns text
language sql
security invoker
set search_path = ''
as $$ select private.set_deshazo_quote_user_role(target_user_id, new_role); $$;

revoke all on function private.get_own_deshazo_quote_role(), private.list_deshazo_quote_users(),
  private.set_deshazo_quote_user_role(uuid, text), public.get_own_deshazo_quote_role(),
  public.list_deshazo_quote_users(), public.set_deshazo_quote_user_role(uuid, text)
  from public, anon, authenticated;

grant usage on schema private to authenticated;
grant execute on function private.get_own_deshazo_quote_role(), private.list_deshazo_quote_users(),
  private.set_deshazo_quote_user_role(uuid, text), public.get_own_deshazo_quote_role(),
  public.list_deshazo_quote_users(), public.set_deshazo_quote_user_role(uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
