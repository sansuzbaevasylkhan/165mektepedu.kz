-- Футердегі ресми байланыс деректерін пайдаланушы көрсеткен мәндерге орнату.
insert into public.site_settings(key, value) values
  ('address', 'Шәкен Айманов көшесі, 4, Әйтеке би кенті, Қазалы ауданы, Қызылорда облысы'),
  ('email', 'kz.sch.165@mail.ru')
on conflict (key) do update
  set value = excluded.value;

insert into public.social_links(platform, url, is_active, sort_order)
values ('instagram', 'https://www.instagram.com/sakenseifullin165', true, 1)
on conflict (platform) do update
  set url = excluded.url,
      is_active = true;

notify pgrst, 'reload schema';
