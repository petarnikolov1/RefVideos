-- The 13 categories of Videos as tiles with a photo (migration `video_categories_tiles`).
-- Each category gets a photo (in the public bucket category-photos, admins upload) and how it sits in its square:
-- photo_zoom (0.5–4, 1 = it just covers the square), photo_x / photo_y (where its middle is, in % of the square's
-- side from the square's middle, -150–150). The old 19 categories become the 13, with their clips (as the admin chose).
alter table public.video_categories add column if not exists photo_url text;
alter table public.video_categories add column if not exists photo_zoom real not null default 1;
alter table public.video_categories add column if not exists photo_x real not null default 0;
alter table public.video_categories add column if not exists photo_y real not null default 0;
alter table public.video_categories drop constraint if exists video_categories_photo_check;
alter table public.video_categories add constraint video_categories_photo_check check (
  (photo_url is null or (length(photo_url) <= 500 and photo_url ~ '^(/cat/[a-z0-9_-]{1,40}\.jpg|https://zinuspouctowujhocevy\.supabase\.co/storage/v1/object/public/category-photos/[A-Za-z0-9/._-]{1,200})$'))
  and photo_zoom between 0.5 and 4 and photo_x between -150 and 150 and photo_y between -150 and 150);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('category-photos', 'category-photos', true, 3145728, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg', 'image/webp', 'image/png'];
drop policy if exists "category photos: admins add" on storage.objects;
drop policy if exists "category photos: admins change" on storage.objects;
drop policy if exists "category photos: admins delete" on storage.objects;
create policy "category photos: admins add" on storage.objects for insert to authenticated
  with check (bucket_id = 'category-photos' and private.is_admin());
create policy "category photos: admins change" on storage.objects for update to authenticated
  using (bucket_id = 'category-photos' and private.is_admin()) with check (bucket_id = 'category-photos' and private.is_admin());
create policy "category photos: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'category-photos' and private.is_admin());

-- the clips of the merged categories go to the category they become part of
insert into public.video_category_items (video_id, category_id)
select i.video_id, m.dst from public.video_category_items i
join (values (6, 18), (3, 18), (10, 18), (11, 5), (14, 12), (15, 12), (19, 20)) as m(src, dst) on m.src = i.category_id
on conflict do nothing;
delete from public.video_categories where id in (3, 6, 10, 11, 14, 15, 17, 19);
update public.video_categories c set name = v.name, sort = v.sort, photo_url = v.photo
from (values
  (18, 'Challenges', 10, '/cat/challenges.jpg'), (20, 'DOGSO', 20, '/cat/dogso.jpg'), (2, 'Handball', 30, '/cat/handball.jpg'),
  (7, 'Holding', 40, '/cat/holding.jpg'), (5, 'Penalty area decisions', 60, '/cat/penalty.jpg'), (8, 'Simulation', 70, '/cat/simulation.jpg'),
  (9, 'Advantage', 80, '/cat/advantage.jpg'), (12, 'Control', 90, '/cat/control.jpg'), (1, 'Offside', 110, '/cat/offside.jpg'),
  (16, 'Teamwork', 120, '/cat/teamwork.jpg'), (13, 'Laws of the Game', 130, null)
) as v(id, name, sort, photo) where c.id = v.id;
insert into public.video_categories (name, sort, photo_url)
select v.name, v.sort, v.photo from (values ('Illegal use of arms', 50, '/cat/arms.jpg'), ('Dissent', 100, '/cat/dissent.jpg')) as v(name, sort, photo)
where not exists (select 1 from public.video_categories c where c.name = v.name);
