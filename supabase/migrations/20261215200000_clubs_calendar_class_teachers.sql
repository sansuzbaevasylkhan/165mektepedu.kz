-- Clubs and verified parent approval for student enrollment.
create table if not exists public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  supervisor text not null default '' check (char_length(supervisor) <= 120),
  schedule text not null default '' check (char_length(schedule) <= 160),
  capacity integer check (capacity is null or capacity between 1 and 500),
  published boolean not null default false,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.clubs enable row level security;
drop policy if exists clubs_public_read on public.clubs;
create policy clubs_public_read on public.clubs for select to anon, authenticated
  using (published or public.is_admin() or public.is_director());
drop policy if exists clubs_staff_manage on public.clubs;
create policy clubs_staff_manage on public.clubs for all to authenticated
  using (public.is_admin() or public.is_director())
  with check (public.is_admin() or public.is_director());
grant select on public.clubs to anon, authenticated;
grant insert, update, delete on public.clubs to authenticated;

create table if not exists public.club_enrollments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(club_id, student_id)
);
create index if not exists club_enrollments_student_idx on public.club_enrollments(student_id, created_at desc);
create index if not exists club_enrollments_club_idx on public.club_enrollments(club_id, status);
alter table public.club_enrollments enable row level security;
drop policy if exists club_enrollments_read on public.club_enrollments;
create policy club_enrollments_read on public.club_enrollments for select to authenticated
  using (student_id = auth.uid() or public.is_admin() or public.is_director() or public.is_parent_of(student_id));
drop policy if exists club_enrollments_student_insert on public.club_enrollments;
create policy club_enrollments_student_insert on public.club_enrollments for insert to authenticated
  with check (student_id = auth.uid() and status = 'pending' and decided_by is null
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'student' and not p.is_blocked)
    and exists (select 1 from public.parent_student_links l where l.student_id=auth.uid() and l.status='approved')
    and exists (select 1 from public.clubs c where c.id = club_id and c.published));
drop policy if exists club_enrollments_parent_update on public.club_enrollments;
create policy club_enrollments_parent_update on public.club_enrollments for update to authenticated
  using (status = 'pending' and public.is_parent_of(student_id))
  with check (status in ('approved','rejected') and decided_by = auth.uid() and public.is_parent_of(student_id));
grant select, insert on public.club_enrollments to authenticated;
grant update (status, decided_by) on public.club_enrollments to authenticated;

create or replace function public.club_enrollment_notification() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_club text;
begin
  select name into v_club from public.clubs where id = new.club_id;
  if tg_op = 'INSERT' then
    insert into public.notifications(user_id,title,body,kind,link)
    select distinct l.parent_id,'Үйірмеге жазылуға рұқсат күтілуде',v_club,'system','/cabinet/clubs'
      from public.parent_student_links l where l.student_id=new.student_id and l.status='approved';
  elsif new.status is distinct from old.status and new.status in ('approved','rejected') then
    insert into public.notifications(user_id,title,body,kind,link)
    values(new.student_id,case when new.status='approved' then 'Үйірмеге жазылу мақұлданды' else 'Үйірмеге жазылу қабылданбады' end,v_club,'system','/clubs');
  end if;
  return new;
end;
$$;
drop trigger if exists club_enrollment_notify on public.club_enrollments;
create trigger club_enrollment_notify after insert or update of status on public.club_enrollments
  for each row execute function public.club_enrollment_notification();

create or replace function public.guard_club_enrollment_capacity() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_capacity integer; v_published boolean; v_count integer;
begin
  select capacity,published into v_capacity,v_published from public.clubs where id=new.club_id for update;
  if not found or not v_published then raise exception 'CLUB_CLOSED' using errcode='23514'; end if;
  if v_capacity is not null then
    select count(*) into v_count from public.club_enrollments where club_id=new.club_id and status in ('pending','approved');
    if v_count >= v_capacity then raise exception 'CLUB_FULL' using errcode='23514'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists club_enrollment_capacity on public.club_enrollments;
create trigger club_enrollment_capacity before insert on public.club_enrollments
  for each row execute function public.guard_club_enrollment_capacity();

-- Public academic-year calendar. Dates are entered by the director; no assumed school dates are seeded.
drop policy if exists academic_years_public_read on public.academic_years;
create policy academic_years_public_read on public.academic_years for select to anon using (true);
grant select on public.academic_years to anon;
create table if not exists public.school_calendar_events (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 180),
  kind text not null check (kind in ('holiday','term','exam','other')),
  starts_on date not null,
  ends_on date not null,
  notes text not null default '' check (char_length(notes) <= 1000),
  published boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists school_calendar_dates_idx on public.school_calendar_events(academic_year_id, starts_on);
alter table public.school_calendar_events enable row level security;
drop policy if exists school_calendar_public_read on public.school_calendar_events;
create policy school_calendar_public_read on public.school_calendar_events for select to anon, authenticated
  using (published or public.is_admin() or public.is_director());
drop policy if exists school_calendar_director_manage on public.school_calendar_events;
create policy school_calendar_director_manage on public.school_calendar_events for all to authenticated
  using (public.is_admin() or public.is_director())
  with check (public.is_admin() or public.is_director());
grant select on public.school_calendar_events to anon, authenticated;
grant insert, update, delete on public.school_calendar_events to authenticated;

-- Public directory contains only contact fields explicitly entered for public use.
create table if not exists public.class_teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  class_name text not null unique check (char_length(btrim(class_name)) between 1 and 20),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  public_phone text not null default '' check (char_length(public_phone) <= 32),
  public_email text not null default '' check (char_length(public_email) <= 160),
  office_hours text not null default '' check (char_length(office_hours) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists class_teacher_teacher_idx on public.class_teacher_assignments(teacher_id);
alter table public.class_teacher_assignments enable row level security;
drop policy if exists class_teacher_director_manage on public.class_teacher_assignments;
create policy class_teacher_director_manage on public.class_teacher_assignments for all to authenticated
  using (public.is_admin() or public.is_director())
  with check ((public.is_admin() or public.is_director()) and exists (
    select 1 from public.profiles p where p.id=teacher_id and p.role='teacher' and not p.is_blocked
  ));
grant select, insert, update, delete on public.class_teacher_assignments to authenticated;

create or replace view public.class_teacher_public_directory as
select a.class_name,p.first_name,p.last_name,a.public_phone,a.public_email,a.office_hours
from public.class_teacher_assignments a
join public.profiles p on p.id=a.teacher_id
where p.role='teacher' and not p.is_blocked;
grant select on public.class_teacher_public_directory to anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.clubs; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.club_enrollments; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.school_calendar_events; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.class_teacher_assignments; exception when duplicate_object then null; end $$;
notify pgrst,'reload schema';
