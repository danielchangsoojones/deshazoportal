-- Settings items use the DeShazo branch directory. Imported items retain their assignment rules.
alter policy "Authenticated users can insert their inspection menu items"
  on public.editable_inspection_menu_items
  with check (
    (select auth.uid()) = user_id
    and case when managed_in_settings then
      branches <@ array(select code from public.list_deshazo_profile_branches())
    else branches <@ public.current_user_branches()
    end
  );

alter policy "Authenticated users can update their inspection menu items"
  on public.editable_inspection_menu_items
  with check (
    (select auth.uid()) = user_id
    and case when managed_in_settings then
      branches <@ array(select code from public.list_deshazo_profile_branches())
    else branches <@ public.current_user_branches()
    end
  );
