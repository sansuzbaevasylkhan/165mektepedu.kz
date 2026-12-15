-- Allow authenticated directors to manage public news and scheduled school events.
drop policy if exists news_director_write on public.news;
create policy news_director_write on public.news
  for all to authenticated
  using (public.is_director())
  with check (public.is_director());

notify pgrst, 'reload schema';
