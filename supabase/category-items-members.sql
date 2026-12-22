-- Every approved member may put any clip (a moment too) into a category, or take it out; the categories themselves
-- (their names, photos, order) stay with the admins.
drop policy if exists "category items: admin or owner add" on public.video_category_items;
drop policy if exists "category items: admin or owner remove" on public.video_category_items;
drop policy if exists "category items: members add" on public.video_category_items;
drop policy if exists "category items: members remove" on public.video_category_items;
create policy "category items: members add" on public.video_category_items for insert to authenticated
  with check (private.is_approved() or private.is_admin());
create policy "category items: members remove" on public.video_category_items for delete to authenticated
  using (private.is_approved() or private.is_admin());
