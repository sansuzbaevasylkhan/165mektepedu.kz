-- Interactive lesson core: additive only; existing assessment tables stay untouched.
create table if not exists public.interactive_lessons (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 180),
  subject_id uuid references public.subjects(id) on delete set null,
  subject_name text not null default '' check (char_length(subject_name) <= 120),
  class_name text not null check (char_length(btrim(class_name)) between 1 and 20),
  topic text not null default '' check (char_length(topic) <= 240),
  duration_minutes smallint not null default 40 check (duration_minutes between 1 and 240),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists interactive_lessons_teacher_idx on public.interactive_lessons(teacher_id,updated_at desc);
create index if not exists interactive_lessons_library_idx on public.interactive_lessons(status,subject_name,class_name);

create table if not exists public.interactive_lesson_slides (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.interactive_lessons(id) on delete cascade,
  position integer not null check (position between 0 and 200),
  title text not null default '' check (char_length(title) <= 180),
  body text not null default '' check (char_length(body) <= 10000),
  media_url text not null default '' check (char_length(media_url) <= 1000),
  background text not null default '#ffffff' check (background ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(lesson_id,position)
);
create index if not exists interactive_lesson_slides_order_idx on public.interactive_lesson_slides(lesson_id,position);

create table if not exists public.interactive_lesson_tasks (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.interactive_lessons(id) on delete cascade,
  slide_id uuid references public.interactive_lesson_slides(id) on delete cascade,
  position integer not null check (position between 0 and 500),
  task_type text not null check (task_type in ('text','image','video','audio','presentation','single','multiple','boolean','written','fill_blank','matching','drag_drop','word_order','hotspot','math','graph','geometry','drawing','photo','audio_answer','poll','word_cloud','map','timed','simulation')),
  prompt text not null check (char_length(btrim(prompt)) between 1 and 5000),
  instruction text not null default '' check (char_length(instruction) <= 3000),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  points numeric(7,2) not null default 1 check (points > 0 and points <= 10000),
  time_limit_seconds integer check (time_limit_seconds is null or time_limit_seconds between 5 and 3600),
  explanation text not null default '' check (char_length(explanation) <= 3000),
  media_url text not null default '' check (char_length(media_url) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists interactive_lesson_tasks_order_idx on public.interactive_lesson_tasks(lesson_id,position);

-- Answer keys are isolated in a teacher-only table; they are never part of student lesson reads.
create table if not exists public.interactive_lesson_task_keys (
  task_id uuid primary key references public.interactive_lesson_tasks(id) on delete cascade,
  correct_answer jsonb not null default 'null'::jsonb,
  rubric text not null default '' check (char_length(rubric) <= 3000),
  updated_at timestamptz not null default now()
);
create table if not exists public.interactive_lesson_assignments (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.interactive_lessons(id) on delete cascade,
  class_name text not null check (char_length(class_name) between 1 and 20),
  assigned_by uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz,
  due_at timestamptz,
  allow_retry boolean not null default false,
  created_at timestamptz not null default now(),
  check (due_at is null or starts_at is null or due_at > starts_at),
  unique(lesson_id,class_name)
);
create index if not exists interactive_lesson_assignments_class_idx on public.interactive_lesson_assignments(class_name,due_at);
create table if not exists public.interactive_lesson_attempts (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.interactive_lesson_assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','graded')),
  score numeric(8,2) not null default 0 check (score >= 0),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  published_at timestamptz,
  unique(assignment_id,student_id)
);
create index if not exists interactive_lesson_attempts_student_idx on public.interactive_lesson_attempts(student_id,started_at desc);
create table if not exists public.interactive_lesson_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.interactive_lesson_attempts(id) on delete cascade,
  task_id uuid not null references public.interactive_lesson_tasks(id) on delete cascade,
  answer jsonb not null default 'null'::jsonb,
  points numeric(8,2),
  teacher_feedback text not null default '' check (char_length(teacher_feedback) <= 3000),
  graded_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique(attempt_id,task_id)
);

alter table public.interactive_lessons enable row level security;
alter table public.interactive_lesson_slides enable row level security;
alter table public.interactive_lesson_tasks enable row level security;
alter table public.interactive_lesson_task_keys enable row level security;
alter table public.interactive_lesson_assignments enable row level security;
alter table public.interactive_lesson_attempts enable row level security;
alter table public.interactive_lesson_answers enable row level security;

drop policy if exists interactive_lessons_read on public.interactive_lessons;
create policy interactive_lessons_read on public.interactive_lessons for select to authenticated using (
  teacher_id=auth.uid() or public.is_director() or (status='published' and exists(
    select 1 from public.interactive_lesson_assignments a join public.class_members cm on cm.class_name=a.class_name
    where a.lesson_id=interactive_lessons.id and cm.student_id=auth.uid()
  ))
);
drop policy if exists interactive_lessons_teacher_insert on public.interactive_lessons;
create policy interactive_lessons_teacher_insert on public.interactive_lessons for insert to authenticated with check (
  teacher_id=auth.uid() and public.is_teacher() and (subject_id is null or public.teacher_can_teach(subject_id,class_name))
);
drop policy if exists interactive_lessons_teacher_update on public.interactive_lessons;
create policy interactive_lessons_teacher_update on public.interactive_lessons for update to authenticated using (teacher_id=auth.uid() and public.is_teacher()) with check (
  teacher_id=auth.uid() and public.is_teacher() and (subject_id is null or public.teacher_can_teach(subject_id,class_name))
);
drop policy if exists interactive_lessons_teacher_delete on public.interactive_lessons;
create policy interactive_lessons_teacher_delete on public.interactive_lessons for delete to authenticated using (teacher_id=auth.uid() and public.is_teacher() and status='draft');

drop policy if exists interactive_slides_read on public.interactive_lesson_slides;
create policy interactive_slides_read on public.interactive_lesson_slides for select to authenticated using (
  exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_slides.lesson_id and (l.teacher_id=auth.uid() or public.is_director() or (l.status='published' and exists(select 1 from public.interactive_lesson_assignments a join public.class_members cm on cm.class_name=a.class_name where a.lesson_id=l.id and cm.student_id=auth.uid()))))
);
drop policy if exists interactive_slides_edit on public.interactive_lesson_slides;
create policy interactive_slides_edit on public.interactive_lesson_slides for all to authenticated using (exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_slides.lesson_id and l.teacher_id=auth.uid() and l.status='draft' and public.is_teacher())) with check (exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_slides.lesson_id and l.teacher_id=auth.uid() and l.status='draft' and public.is_teacher()));

drop policy if exists interactive_tasks_read on public.interactive_lesson_tasks;
create policy interactive_tasks_read on public.interactive_lesson_tasks for select to authenticated using (
  exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_tasks.lesson_id and (l.teacher_id=auth.uid() or public.is_director() or (l.status='published' and exists(select 1 from public.interactive_lesson_assignments a join public.class_members cm on cm.class_name=a.class_name where a.lesson_id=l.id and cm.student_id=auth.uid()))))
);
drop policy if exists interactive_tasks_edit on public.interactive_lesson_tasks;
create policy interactive_tasks_edit on public.interactive_lesson_tasks for all to authenticated using (exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_tasks.lesson_id and l.teacher_id=auth.uid() and l.status='draft' and public.is_teacher())) with check (exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_tasks.lesson_id and l.teacher_id=auth.uid() and l.status='draft' and public.is_teacher()));
drop policy if exists interactive_task_keys_teacher on public.interactive_lesson_task_keys;
create policy interactive_task_keys_teacher on public.interactive_lesson_task_keys for all to authenticated using (exists(select 1 from public.interactive_lesson_tasks t join public.interactive_lessons l on l.id=t.lesson_id where t.id=interactive_lesson_task_keys.task_id and l.teacher_id=auth.uid() and public.is_teacher())) with check (exists(select 1 from public.interactive_lesson_tasks t join public.interactive_lessons l on l.id=t.lesson_id where t.id=interactive_lesson_task_keys.task_id and l.teacher_id=auth.uid() and public.is_teacher()));

drop policy if exists interactive_assignments_read on public.interactive_lesson_assignments;
create policy interactive_assignments_read on public.interactive_lesson_assignments for select to authenticated using (
  assigned_by=auth.uid() or public.is_director() or exists(select 1 from public.class_members cm where cm.class_name=interactive_lesson_assignments.class_name and cm.student_id=auth.uid())
);
drop policy if exists interactive_assignments_teacher on public.interactive_lesson_assignments;
create policy interactive_assignments_teacher on public.interactive_lesson_assignments for all to authenticated using (assigned_by=auth.uid() and public.is_teacher() and exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_assignments.lesson_id and l.teacher_id=auth.uid() and l.status='published')) with check (assigned_by=auth.uid() and public.is_teacher() and exists(select 1 from public.interactive_lessons l where l.id=interactive_lesson_assignments.lesson_id and l.teacher_id=auth.uid() and l.status='published' and l.class_name=interactive_lesson_assignments.class_name));

drop policy if exists interactive_attempts_read on public.interactive_lesson_attempts;
create policy interactive_attempts_read on public.interactive_lesson_attempts for select to authenticated using (student_id=auth.uid() or public.is_director() or exists(select 1 from public.interactive_lesson_assignments a join public.interactive_lessons l on l.id=a.lesson_id where a.id=assignment_id and l.teacher_id=auth.uid()));
drop policy if exists interactive_attempts_student_insert on public.interactive_lesson_attempts;
create policy interactive_attempts_student_insert on public.interactive_lesson_attempts for insert to authenticated with check (student_id=auth.uid() and public.is_student() and status='in_progress' and exists(select 1 from public.interactive_lesson_assignments a join public.class_members cm on cm.class_name=a.class_name and cm.student_id=auth.uid() join public.interactive_lessons l on l.id=a.lesson_id and l.status='published' where a.id=assignment_id and (a.starts_at is null or now()>=a.starts_at) and (a.due_at is null or now()<=a.due_at)));
drop policy if exists interactive_answers_read on public.interactive_lesson_answers;
create policy interactive_answers_read on public.interactive_lesson_answers for select to authenticated using (exists(select 1 from public.interactive_lesson_attempts at where at.id=attempt_id and (at.student_id=auth.uid() or public.is_director() or exists(select 1 from public.interactive_lesson_assignments a join public.interactive_lessons l on l.id=a.lesson_id where a.id=at.assignment_id and l.teacher_id=auth.uid()))));
drop policy if exists interactive_answers_student_write on public.interactive_lesson_answers;
create policy interactive_answers_student_write on public.interactive_lesson_answers for insert to authenticated with check (exists(select 1 from public.interactive_lesson_attempts at where at.id=attempt_id and at.student_id=auth.uid() and at.status='in_progress') and exists(select 1 from public.interactive_lesson_tasks t where t.id=interactive_lesson_answers.task_id));
drop policy if exists interactive_answers_student_update on public.interactive_lesson_answers;
create policy interactive_answers_student_update on public.interactive_lesson_answers for update to authenticated using (exists(select 1 from public.interactive_lesson_attempts at where at.id=attempt_id and at.student_id=auth.uid() and at.status='in_progress')) with check (exists(select 1 from public.interactive_lesson_attempts at where at.id=attempt_id and at.student_id=auth.uid() and at.status='in_progress'));
drop policy if exists interactive_answers_teacher_grade on public.interactive_lesson_answers;
create policy interactive_answers_teacher_grade on public.interactive_lesson_answers for update to authenticated using (exists(select 1 from public.interactive_lesson_attempts at join public.interactive_lesson_assignments a on a.id=at.assignment_id join public.interactive_lessons l on l.id=a.lesson_id where at.id=attempt_id and l.teacher_id=auth.uid() and public.is_teacher())) with check (exists(select 1 from public.interactive_lesson_attempts at join public.interactive_lesson_assignments a on a.id=at.assignment_id join public.interactive_lessons l on l.id=a.lesson_id where at.id=attempt_id and l.teacher_id=auth.uid() and public.is_teacher() and graded_by=auth.uid()));

grant select,insert,update,delete on public.interactive_lessons,public.interactive_lesson_slides,public.interactive_lesson_tasks,public.interactive_lesson_task_keys,public.interactive_lesson_assignments,public.interactive_lesson_attempts,public.interactive_lesson_answers to authenticated;
do $$ begin alter publication supabase_realtime add table public.interactive_lessons; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.interactive_lesson_slides; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.interactive_lesson_tasks; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.interactive_lesson_assignments; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.interactive_lesson_attempts; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.interactive_lesson_answers; exception when duplicate_object then null; end $$;
notify pgrst,'reload schema';
