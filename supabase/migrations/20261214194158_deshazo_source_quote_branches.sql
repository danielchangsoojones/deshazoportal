create or replace function private.apply_deshazo_quote_branch()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := coalesce(auth.uid(), new.uploaded_by_user_id, new.user_id);
  branches text[] := private.deshazo_branches_for_user(actor);
  linked_branch text;
  source_quote boolean := coalesce(new.split_type in (
    'external_crane_d_number_blank', 'external_work_order_d_number', 'external_work_order_service_call'
  ), false);
  trusted_source_quote boolean := auth.uid() is null and source_quote;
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

  if trusted_source_quote then
    new.branch_code := linked_branch;
    if tg_op = 'INSERT' then
      new.report_data := jsonb_set(new.report_data, '{branch}',
        to_jsonb('DESHAZO Branch: ' || coalesce(linked_branch, 'Unassigned')));
    end if;
  else
    new.branch_code := coalesce(linked_branch, requested_branch,
      case when tg_op = 'INSERT' and cardinality(branches) = 1 then branches[1] end);
  end if;

  if tg_op = 'INSERT' and not trusted_source_quote and (auth.uid() is not null or requested_branch is not null)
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

create or replace function private.can_access_deshazo_quote_branch(code text, owner_id uuid, uploader_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    auth.uid() = coalesce(owner_id, uploader_id)
    or code = any(private.deshazo_branches_for_user(auth.uid()))
  );
$$;

create function public.resolve_deshazo_source_quote_branch(actor uuid, work_order bigint)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with source as (
    select private.deshazo_work_order_branch(service_location_name) as code
    from public.deshazo_external_work_orders where work_order_id = work_order
  ),
  resolved as (select (select code from source) as code)
  select jsonb_build_object(
    'code', code,
    'assigned', coalesce(code = any(private.deshazo_branches_for_user(actor)), false)
  )
  from resolved;
$$;

revoke all on function public.resolve_deshazo_source_quote_branch(uuid, bigint) from public, anon, authenticated;
grant execute on function public.resolve_deshazo_source_quote_branch(uuid, bigint) to service_role;

notify pgrst, 'reload schema';
