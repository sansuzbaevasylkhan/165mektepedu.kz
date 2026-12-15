create table if not exists public.parent_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 200),
  description text not null default '' check (char_length(description) <= 3000),
  meeting_at timestamptz not null,
  location text not null default '' check (char_length(location) <= 200),
  published boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists parent_meetings_schedule_idx on public.parent_meetings(meeting_at) where published;
alter table public.parent_meetings enable row level security;

drop policy if exists parent_meetings_read on public.parent_meetings;
create policy parent_meetings_read on public.parent_meetings for select to authenticated
  using (public.is_admin() or public.is_director() or (public.is_active() and published));
drop policy if exists parent_meetings_manage on public.parent_meetings;
create policy parent_meetings_manage on public.parent_meetings for all to authenticated
  using (public.is_admin() or public.is_director())
  with check ((public.is_admin() or public.is_director()) and created_by = auth.uid());
grant select, insert, update, delete on public.parent_meetings to authenticated;

create table if not exists public.parent_meeting_rsvps (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.parent_meetings(id) on delete cascade,
  parent_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  attending boolean not null,
  updated_at timestamptz not null default now(),
  unique(meeting_id, parent_id, student_id)
);
create index if not exists parent_meeting_rsvps_meeting_idx on public.parent_meeting_rsvps(meeting_id, attending);
alter table public.parent_meeting_rsvps enable row level security;

drop policy if exists parent_meeting_rsvps_read on public.parent_meeting_rsvps;
create policy parent_meeting_rsvps_read on public.parent_meeting_rsvps for select to authenticated
  using (parent_id = auth.uid() or public.is_admin() or public.is_director());
drop policy if exists parent_meeting_rsvps_parent_insert on public.parent_meeting_rsvps;
create policy parent_meeting_rsvps_parent_insert on public.parent_meeting_rsvps for insert to authenticated
  with check (parent_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'parent' and not p.is_blocked) and exists (
    select 1 from public.parent_student_links l
    where l.parent_id = auth.uid() and l.student_id = parent_meeting_rsvps.student_id and l.status = 'approved'
  ) and exists (select 1 from public.parent_meetings m where m.id = parent_meeting_rsvps.meeting_id and m.published));
drop policy if exists parent_meeting_rsvps_parent_update on public.parent_meeting_rsvps;
create policy parent_meeting_rsvps_parent_update on public.parent_meeting_rsvps for update to authenticated
  using (parent_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'parent' and not p.is_blocked) and exists (
    select 1 from public.parent_student_links l
    where l.parent_id = auth.uid() and l.student_id = parent_meeting_rsvps.student_id and l.status = 'approved'
  ) and exists (select 1 from public.parent_meetings m where m.id = parent_meeting_rsvps.meeting_id and m.published))
  with check (parent_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'parent' and not p.is_blocked) and exists (
    select 1 from public.parent_student_links l
    where l.parent_id = auth.uid() and l.student_id = parent_meeting_rsvps.student_id and l.status = 'approved'
  ) and exists (select 1 from public.parent_meetings m where m.id = parent_meeting_rsvps.meeting_id and m.published));
grant select, insert, update on public.parent_meeting_rsvps to authenticated;

create or replace function public.notify_parent_meeting() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    insert into public.notifications(user_id, title, body, kind, link)
    select distinct l.parent_id, 'Ата-аналар жиналысы жарияланды',
      new.title || ' · ' || to_char(new.meeting_at at time zone 'Asia/Oral', 'DD.MM.YYYY HH24:MI'),
      'system', '/cabinet/meetings'
    from public.parent_student_links l
    where l.status = 'approved'
    on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists parent_meeting_notify on public.parent_meetings;
create trigger parent_meeting_notify after insert or update of published on public.parent_meetings
  for each row execute function public.notify_parent_meeting();

create table if not exists public.bell_schedule_entries (
  id uuid primary key default gen_random_uuid(),
  grade_group text not null default 'Барлық сынып' check (char_length(btrim(grade_group)) between 1 and 40),
  lesson_number smallint not null check (lesson_number between 1 and 15),
  lesson_start time not null,
  lesson_end time not null,
  break_start time not null,
  break_end time not null,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  check (lesson_start < lesson_end and lesson_end <= break_start and break_start < break_end),
  unique(grade_group, lesson_number)
);
create index if not exists bell_schedule_order_idx on public.bell_schedule_entries(grade_group, sort_order, lesson_number);
alter table public.bell_schedule_entries enable row level security;
drop policy if exists bell_schedule_public_read on public.bell_schedule_entries;
create policy bell_schedule_public_read on public.bell_schedule_entries for select to anon, authenticated using (true);
drop policy if exists bell_schedule_director_manage on public.bell_schedule_entries;
create policy bell_schedule_director_manage on public.bell_schedule_entries for all to authenticated
  using (public.is_admin() or public.is_director())
  with check (public.is_admin() or public.is_director());
grant select on public.bell_schedule_entries to anon, authenticated;
grant insert, update, delete on public.bell_schedule_entries to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.parent_meetings;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.parent_meeting_rsvps;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.bell_schedule_entries;
exception when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';
