-- Public school events use the existing editorial news flow; feedback is stored privately.
alter table public.news add column if not exists event_at timestamptz;
alter table public.news add column if not exists event_location text not null default '';

create index if not exists news_published_event_idx
  on public.news(event_at) where published and event_at is not null;

drop policy if exists subjects_public_catalog on public.subjects;
create policy subjects_public_catalog on public.subjects for select to anon using (true);
grant select on public.subjects to anon;

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  phone text not null default '' check (char_length(phone) <= 32),
  email text not null default '' check (char_length(email) <= 254),
  topic text not null check (char_length(btrim(topic)) between 2 and 120),
  message text not null check (char_length(btrim(message)) between 10 and 3000),
  status text not null default 'new' check (status in ('new','answered','archived')),
  created_at timestamptz not null default now(),
  check (phone <> '' or email <> ''),
  check (email = '' or email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
);

create index if not exists contact_messages_created_idx on public.contact_messages(created_at desc);
alter table public.contact_messages enable row level security;

drop policy if exists contact_messages_public_submit on public.contact_messages;
create policy contact_messages_public_submit on public.contact_messages
  for insert to anon, authenticated
  with check (status = 'new' and char_length(btrim(name)) between 2 and 100
    and char_length(btrim(topic)) between 2 and 120
    and char_length(btrim(message)) between 10 and 3000);

drop policy if exists contact_messages_staff_read on public.contact_messages;
create policy contact_messages_staff_read on public.contact_messages
  for select to authenticated using (public.is_admin() or public.is_director());

drop policy if exists contact_messages_staff_update on public.contact_messages;
create policy contact_messages_staff_update on public.contact_messages
  for update to authenticated using (public.is_admin() or public.is_director())
  with check (public.is_admin() or public.is_director());

revoke insert, update on public.contact_messages from anon, authenticated;
grant insert (name, phone, email, topic, message) on public.contact_messages to anon, authenticated;
grant select on public.contact_messages to authenticated;
grant update (status) on public.contact_messages to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.contact_messages;
exception when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';
