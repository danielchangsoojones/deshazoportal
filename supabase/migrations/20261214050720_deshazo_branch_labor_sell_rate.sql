alter table private.deshazo_quote_branch_notes
  add column labor_sell_rate numeric
  check (labor_sell_rate >= 0 and labor_sell_rate < 'Infinity'::numeric
    and labor_sell_rate = round(labor_sell_rate, 2));

create function private.get_deshazo_branch_labor_sell_rate(code text)
returns numeric language plpgsql stable security definer set search_path = '' as $$
begin
  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can view branch labor defaults.' using errcode = '42501';
  end if;
  return (select labor_sell_rate from private.deshazo_quote_branch_notes where branch_code = code);
end;
$$;

create function private.set_deshazo_branch_labor_sell_rate(code text, rate numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.get_own_deshazo_quote_role() is distinct from 'manager' then
    raise exception 'Only managers can set branch labor defaults.' using errcode = '42501';
  end if;
  if rate is not null and (rate < 0 or rate >= 'Infinity'::numeric or rate <> round(rate, 2)) then
    raise exception 'Enter a nonnegative hourly rate with up to two decimal places.' using errcode = '22023';
  end if;

  insert into private.deshazo_quote_branch_notes (branch_code, labor_sell_rate)
  values (code, rate)
  on conflict (branch_code) do update set labor_sell_rate = excluded.labor_sell_rate;
end;
$$;

create function public.get_deshazo_branch_labor_sell_rate(code text)
returns numeric language sql stable security invoker set search_path = '' as $$
  select private.get_deshazo_branch_labor_sell_rate(code);
$$;

create function public.set_deshazo_branch_labor_sell_rate(code text, rate numeric)
returns void language sql security invoker set search_path = '' as $$
  select private.set_deshazo_branch_labor_sell_rate(code, rate);
$$;

revoke all on function private.get_deshazo_branch_labor_sell_rate(text), private.set_deshazo_branch_labor_sell_rate(text, numeric),
  public.get_deshazo_branch_labor_sell_rate(text), public.set_deshazo_branch_labor_sell_rate(text, numeric)
  from public, anon, authenticated;
grant execute on function private.get_deshazo_branch_labor_sell_rate(text), private.set_deshazo_branch_labor_sell_rate(text, numeric),
  public.get_deshazo_branch_labor_sell_rate(text), public.set_deshazo_branch_labor_sell_rate(text, numeric)
  to authenticated;

create function private.apply_deshazo_branch_labor_sell_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rate numeric;
begin
  select labor_sell_rate into rate
  from private.deshazo_quote_branch_notes
  where branch_code = new.branch_code;

  if rate is not null then
    new.equipment_rental_settings := jsonb_set(
      new.equipment_rental_settings, '{inspectionQuote,laborSellRate}', to_jsonb(rate)
    );
  end if;
  return new;
end;
$$;

revoke all on function private.apply_deshazo_branch_labor_sell_rate() from public, anon, authenticated;

-- PostgreSQL runs same-event triggers in name order. Resolve the branch first.
create trigger apply_deshazo_quote_branch_labor_sell_rate
before insert on public.jobs_quoting_items
for each row
when (new.branch_code is not null and jsonb_typeof(new.equipment_rental_settings #> '{inspectionQuote,selectedSections}') = 'array')
execute function private.apply_deshazo_branch_labor_sell_rate();

notify pgrst, 'reload schema';
