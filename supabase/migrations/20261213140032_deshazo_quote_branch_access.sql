create table private.deshazo_quote_user_branches (
  user_id uuid primary key references auth.users(id) on delete cascade,
  branches text[] not null default '{}'
);
create table private.deshazo_quote_branch_notes (
  branch_code text primary key check (branch_code ~ '^[0-9]{3}$'),
  frequent text,
  periodic text
);
alter table private.deshazo_quote_user_branches enable row level security;
alter table private.deshazo_quote_branch_notes enable row level security;
revoke all on private.deshazo_quote_user_branches, private.deshazo_quote_branch_notes from public, anon, authenticated;

create function private.normalize_deshazo_branches(codes text[])
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct lpad(btrim(code), 3, '0')), '{}')
  from unnest(codes) as entry(code) where btrim(code) ~ '^[0-9]{1,3}$';
$$;

insert into private.deshazo_quote_user_branches (user_id, branches)
select u.id, private.normalize_deshazo_branches(t.deshazo_branches)
from public.user_tags t join auth.users u on u.id = t.user_id
where cardinality(t.deshazo_branches) > 0;

create function private.deshazo_branches_for_user(target uuid)
returns text[] language sql stable set search_path = '' as $$
  select coalesce((select branches from private.deshazo_quote_user_branches where user_id = target), '{}');
$$;

create function private.get_deshazo_quote_branches(target uuid)
returns text[] language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or (target is distinct from auth.uid() and private.get_own_deshazo_quote_role() is distinct from 'manager') then
    raise exception 'Only managers can view other users’ branch assignments.' using errcode = '42501';
  end if;
  return private.deshazo_branches_for_user(target);
end;
$$;

create function private.set_deshazo_quote_branches(target uuid, codes text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare normalized text[] := private.normalize_deshazo_branches(codes);
begin
  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can assign branches.' using errcode = '42501';
  end if;
  insert into private.deshazo_quote_user_branches (user_id, branches) values (target, normalized)
  on conflict (user_id) do update set branches = excluded.branches;
  return normalized;
end;
$$;

create function private.get_deshazo_quote_branch_notes(code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can view branch defaults.' using errcode = '42501';
  end if;
  return (select jsonb_build_object('frequent', n.frequent, 'periodic', n.periodic)
    from private.deshazo_quote_branch_notes n where n.branch_code = code);
end;
$$;

create function private.set_deshazo_quote_branch_notes(codes text[], frequent_note text, periodic_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can change branch defaults.' using errcode = '42501';
  end if;
  if greatest(length(frequent_note), length(periodic_note)) > 10000 then
    raise exception 'Inspection notes must be at most 10,000 characters.' using errcode = '22023';
  end if;
  insert into private.deshazo_quote_branch_notes (branch_code, frequent, periodic)
  select code, nullif(btrim(frequent_note), ''), nullif(btrim(periodic_note), '')
  from unnest(private.normalize_deshazo_branches(codes)) as entry(code)
  on conflict (branch_code) do update set frequent = excluded.frequent, periodic = excluded.periodic;
end;
$$;

create function public.get_deshazo_quote_branches(target uuid)
returns text[] language sql stable set search_path = '' as $$ select private.get_deshazo_quote_branches(target); $$;
create function public.set_deshazo_quote_branches(target uuid, codes text[])
returns text[] language sql set search_path = '' as $$ select private.set_deshazo_quote_branches(target, codes); $$;
create function public.get_deshazo_quote_branch_notes(code text)
returns jsonb language sql stable set search_path = '' as $$ select private.get_deshazo_quote_branch_notes(code); $$;
create function public.set_deshazo_quote_branch_notes(codes text[], frequent_note text, periodic_note text)
returns void language sql set search_path = '' as $$ select private.set_deshazo_quote_branch_notes(codes, frequent_note, periodic_note); $$;

revoke all on function private.normalize_deshazo_branches(text[]), private.deshazo_branches_for_user(uuid) from public, anon, authenticated;
revoke all on function private.get_deshazo_quote_branches(uuid), private.set_deshazo_quote_branches(uuid, text[]),
  private.get_deshazo_quote_branch_notes(text), private.set_deshazo_quote_branch_notes(text[], text, text),
  public.get_deshazo_quote_branches(uuid), public.set_deshazo_quote_branches(uuid, text[]),
  public.get_deshazo_quote_branch_notes(text), public.set_deshazo_quote_branch_notes(text[], text, text) from public, anon, authenticated;
grant execute on function private.get_deshazo_quote_branches(uuid), private.set_deshazo_quote_branches(uuid, text[]),
  private.get_deshazo_quote_branch_notes(text), private.set_deshazo_quote_branch_notes(text[], text, text),
  public.get_deshazo_quote_branches(uuid), public.set_deshazo_quote_branches(uuid, text[]),
  public.get_deshazo_quote_branch_notes(text), public.set_deshazo_quote_branch_notes(text[], text, text) to authenticated;

alter table public.jobs_quoting_items add column branch_code text check (branch_code ~ '^[0-9]{3}$');
create index jobs_quoting_items_branch_code_idx on public.jobs_quoting_items(branch_code);

create function private.deshazo_work_order_branch(location_name text)
returns text language sql immutable set search_path = '' as $$
  select lpad(coalesce(parts[1], parts[2]), 3, '0')
  from regexp_match(btrim(location_name), '^(?:branch[[:space:]]+([0-9]{1,3})|([0-9]{3}))(?=$|[[:space:]–:-])', 'i') as matched(parts);
$$;

update public.jobs_quoting_items item
set branch_code = private.deshazo_work_order_branch(work.service_location_name)
from public.deshazo_external_work_orders work
where item.deshazo_external_inspection_report_work_order_id = work.work_order_id
  and private.deshazo_work_order_branch(work.service_location_name) is not null;

create function private.apply_deshazo_quote_branch()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := coalesce(auth.uid(), new.uploaded_by_user_id, new.user_id);
  branches text[] := private.deshazo_branches_for_user(actor);
  linked_branch text;
  requested_branch text := new.branch_code;
  settings jsonb;
  sections jsonb;
  scope_text text;
begin
  if tg_op = 'UPDATE' and auth.uid() is not null then
    -- Quote edits must not move the quote or replace its owner/source.
    new.branch_code := old.branch_code;
    new.user_id := old.user_id;
    new.uploaded_by_user_id := old.uploaded_by_user_id;
    new.deshazo_external_inspection_report_work_order_id := old.deshazo_external_inspection_report_work_order_id;
    new.run_id := old.run_id;
    new.pdf_bucket := old.pdf_bucket;
    new.pdf_storage_path := old.pdf_storage_path;
    new.pdf_url := old.pdf_url;
    return new;
  end if;

  if new.deshazo_external_inspection_report_work_order_id is not null then
    select private.deshazo_work_order_branch(work.service_location_name) into linked_branch
    from public.deshazo_external_work_orders work
    where work.work_order_id = new.deshazo_external_inspection_report_work_order_id;
  end if;

  new.branch_code := coalesce(linked_branch, new.branch_code,
    case when tg_op = 'INSERT' and cardinality(branches) = 1 then branches[1] end);

  if tg_op = 'INSERT' and (auth.uid() is not null or requested_branch is not null)
    and (new.branch_code is null or not (new.branch_code = any(branches))) then
    raise exception 'This quote belongs to a branch you are not assigned to.' using errcode = '42501';
  end if;

  settings := new.equipment_rental_settings -> 'inspectionQuote';
  if tg_op = 'INSERT' and new.branch_code is not null and jsonb_typeof(settings -> 'selectedSections') = 'array' then
    select jsonb_agg(
      case when replacement.note is null then section.value
        else jsonb_set(section.value, '{scope}', to_jsonb(replacement.note)) end
      order by section.position
    ) into sections
    from jsonb_array_elements(settings -> 'selectedSections') with ordinality as section(value, position)
    join private.deshazo_quote_branch_notes notes on notes.branch_code = new.branch_code
    cross join lateral (select case section.value ->> 'id'
      when 'frequent-inspections' then notes.frequent
      when 'periodic-inspections' then notes.periodic end as note) replacement;

    if sections is not null then
      select string_agg((value ->> 'title') || E'\n' || (value ->> 'scope'), E'\n\n' order by position)
      into scope_text from jsonb_array_elements(sections) with ordinality as section(value, position);
      settings := settings || jsonb_build_object('selectedSections', sections, 'generatedScopeOfWork', scope_text);
      new.equipment_rental_settings := jsonb_set(new.equipment_rental_settings, '{inspectionQuote}', settings);
      new.report_data := jsonb_set(new.report_data, '{scopeOfWork}', to_jsonb(scope_text));
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.apply_deshazo_quote_branch(), private.deshazo_work_order_branch(text) from public, anon, authenticated;
create trigger apply_deshazo_quote_branch
before insert or update of branch_code, run_id, user_id, uploaded_by_user_id,
  deshazo_external_inspection_report_work_order_id, pdf_bucket, pdf_storage_path, pdf_url
on public.jobs_quoting_items for each row execute function private.apply_deshazo_quote_branch();

create function private.can_access_deshazo_quote_branch(code text, owner_id uuid, uploader_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and case when code is null
    then auth.uid() = coalesce(uploader_id, owner_id)
    else code = any(private.deshazo_branches_for_user(auth.uid())) end;
$$;
revoke all on function private.can_access_deshazo_quote_branch(text, uuid, uuid) from public, anon;
grant execute on function private.can_access_deshazo_quote_branch(text, uuid, uuid) to authenticated;

create policy "Restrict quote items to assigned branches" on public.jobs_quoting_items
as restrictive for all to authenticated
using (private.can_access_deshazo_quote_branch(branch_code, user_id, uploaded_by_user_id))
with check (private.can_access_deshazo_quote_branch(branch_code, user_id, uploaded_by_user_id));

create policy "Restrict quote results to accessible items" on public.jobs_quoting_item_results
as restrictive for all to authenticated
using (exists (select 1 from public.jobs_quoting_items item where item.id = job_quote_item_id))
with check (exists (select 1 from public.jobs_quoting_items item where item.id = job_quote_item_id));

create policy "Restrict quote runs to owned runs or accessible items" on public.jobs_quoting_runs
as restrictive for select to authenticated
using (user_id = (select auth.uid()) or exists (
  select 1 from public.jobs_quoting_items item where item.run_id = jobs_quoting_runs.id
));

create policy "Restrict quote PDF downloads to accessible items" on storage.objects
as restrictive for select to authenticated
using (bucket_id <> 'jobs-quoting-pdfs' or exists (
  select 1 from public.jobs_quoting_items item
  where item.pdf_bucket = storage.objects.bucket_id and item.pdf_storage_path = storage.objects.name
));

create function public.resolve_deshazo_quote_branch(actor uuid, work_order bigint, requested_branch text)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  branches text[] := private.deshazo_branches_for_user(actor);
  selected_branch text;
begin
  select private.deshazo_work_order_branch(work.service_location_name) into selected_branch
  from public.deshazo_external_work_orders work where work.work_order_id = work_order;
  selected_branch := coalesce(selected_branch, nullif(requested_branch, ''),
    case when cardinality(branches) = 1 then branches[1] end);
  if selected_branch is null then
    raise exception 'Select a branch assigned to you before creating this quote.' using errcode = '22023';
  end if;
  if not (selected_branch = any(branches)) then
    raise exception 'This quote belongs to a branch you are not assigned to.' using errcode = '42501';
  end if;
  return selected_branch;
end;
$$;
revoke all on function public.resolve_deshazo_quote_branch(uuid, bigint, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant select on private.deshazo_quote_user_branches to service_role;
grant execute on function private.deshazo_branches_for_user(uuid), private.deshazo_work_order_branch(text),
  public.resolve_deshazo_quote_branch(uuid, bigint, text) to service_role;

revoke execute on function public.save_own_deshazo_profile_branches(text, text, text, text[]),
  private.save_own_deshazo_profile_branches(text, text, text, text[]) from public, anon, authenticated;

notify pgrst, 'reload schema';
