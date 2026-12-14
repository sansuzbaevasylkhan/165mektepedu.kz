-- БЖБ / ТЖБ: оқушыға жауап кілті ашылмайтын, мектеп рөлдерімен қорғалған модуль.
create or replace function public.is_student() returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='student' and not coalesce(is_blocked,false));
$$;
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  class_name text not null check (char_length(class_name) between 1 and 20),
  assessment_type text not null check (assessment_type in ('bjb','tjb')),
  title text not null check (char_length(title) between 1 and 200),
  quarter smallint not null check (quarter between 1 and 4),
  section_title text not null default '' check (char_length(section_title) <= 200),
  description text not null default '' check (char_length(description) <= 5000),
  max_score numeric(7,2) not null check (max_score > 0 and max_score <= 10000),
  duration_minutes smallint not null check (duration_minutes between 1 and 360),
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft','published','closed','archived')),
  input_mode text not null default 'manual' check (input_mode in ('manual','file')),
  file_path text,
  audience_mode text not null default 'class' check (audience_mode in ('class','students')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists assessments_creator_idx on public.assessments(creator_id, created_at desc);
create index if not exists assessments_class_idx on public.assessments(class_name, status, assessment_type);
alter table public.assessments add column if not exists audience_mode text not null default 'class' check (audience_mode in ('class','students'));

create table if not exists public.assessment_questions (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  position integer not null check (position between 0 and 500), question_type text not null check (question_type in ('single','multiple','short','written','boolean','matching','math','image','file')),
  prompt text not null check (char_length(prompt) between 1 and 10000), image_path text,
  points numeric(7,2) not null check (points > 0 and points <= 10000), criteria text not null default '', descriptor text not null default '',
  unique (assessment_id, position)
);
create table if not exists public.assessment_options (
  id uuid primary key default gen_random_uuid(), question_id uuid not null references public.assessment_questions(id) on delete cascade,
  position integer not null default 0, option_text text not null check (char_length(option_text) between 1 and 2000), unique (question_id, position)
);
-- Дұрыс жауап жеке кестеде: оқушының SELECT API-сі бұл мәндерді ешқашан қайтармайды.
create table if not exists public.assessment_question_keys (
  question_id uuid primary key references public.assessment_questions(id) on delete cascade,
  correct_answer jsonb not null default 'null'::jsonb
);
create table if not exists public.assessment_assignments (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade, created_at timestamptz not null default now(),
  unique (assessment_id, student_id)
);
create table if not exists public.assessment_attempts (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','graded')),
  started_at timestamptz not null default now(), submitted_at timestamptz,
  objective_score numeric(7,2) not null default 0 check (objective_score >= 0),
  unique (assessment_id, student_id)
);
create table if not exists public.assessment_answers (
  id uuid primary key default gen_random_uuid(), attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id) on delete cascade,
  answer jsonb not null default 'null'::jsonb, updated_at timestamptz not null default now(), unique (attempt_id, question_id)
);
create table if not exists public.assessment_results (
  attempt_id uuid primary key references public.assessment_attempts(id) on delete cascade,
  score numeric(7,2) not null check (score >= 0), feedback text not null default '' check (char_length(feedback) <= 5000),
  graded_by uuid references public.profiles(id) on delete set null, graded_at timestamptz not null default now(), published_at timestamptz,
  journal_entry_id uuid references public.journal_entries(id) on delete set null
);
create table if not exists public.assessment_feedback (
  id uuid primary key default gen_random_uuid(), attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id) on delete cascade,
  points numeric(7,2) not null check (points >= 0), comment text not null default '' check (char_length(comment) <= 3000),
  grader_id uuid not null references public.profiles(id) on delete restrict, created_at timestamptz not null default now(), unique (attempt_id, question_id)
);
create table if not exists public.assessment_activity_logs (
  id bigint generated always as identity primary key, assessment_id uuid not null references public.assessments(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null, action text not null, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);

create or replace function public.assessment_can_access(p_assessment uuid, p_write boolean default false) returns boolean
language sql stable security definer set search_path=public as $$
 select exists (select 1 from public.assessments a where a.id=p_assessment and (
   (public.is_teacher() and a.creator_id=auth.uid() and (not p_write or public.teacher_can_teach(a.subject_id,a.class_name)))
   or (not p_write and public.is_director())
   or (not p_write and public.is_student() and a.status in ('published','closed') and ((a.audience_mode='class' and public.student_class()=a.class_name) or exists (
       select 1 from public.assessment_assignments x where x.assessment_id=a.id and x.student_id=auth.uid())))
 ))
$$;
create or replace function public.assessment_attempt_access(p_attempt uuid, p_write boolean default false) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=p_attempt and (
   (not p_write and (public.is_director() or (public.is_teacher() and a.creator_id=auth.uid())))
   or (t.student_id=auth.uid() and (not p_write or (t.status='in_progress' and now()<t.started_at+make_interval(mins=>a.duration_minutes) and (a.ends_at is null or now()<a.ends_at))))
 ))
$$;
create or replace function public.assessment_can_edit(p_assessment uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.assessments a where a.id=p_assessment and a.creator_id=auth.uid() and a.status='draft' and public.is_teacher() and public.teacher_can_teach(a.subject_id,a.class_name))
$$;

alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.assessment_options enable row level security;
alter table public.assessment_question_keys enable row level security;
alter table public.assessment_assignments enable row level security;
alter table public.assessment_attempts enable row level security;
alter table public.assessment_answers enable row level security;
alter table public.assessment_results enable row level security;
alter table public.assessment_feedback enable row level security;
alter table public.assessment_activity_logs enable row level security;

drop policy if exists assessments_select on public.assessments;
create policy assessments_select on public.assessments for select to authenticated using (public.assessment_can_access(id,false) or (public.is_teacher() and creator_id=auth.uid()));
drop policy if exists assessments_insert on public.assessments;
create policy assessments_insert on public.assessments for insert to authenticated with check (public.is_teacher() and creator_id=auth.uid() and public.teacher_can_teach(subject_id,class_name));
drop policy if exists assessments_update on public.assessments;
create policy assessments_update on public.assessments for update to authenticated using (public.is_teacher() and creator_id=auth.uid()) with check (public.is_teacher() and creator_id=auth.uid() and public.teacher_can_teach(subject_id,class_name));
drop policy if exists assessments_delete on public.assessments;
create policy assessments_delete on public.assessments for delete to authenticated using (public.is_teacher() and creator_id=auth.uid() and status='draft');

drop policy if exists assessment_questions_select on public.assessment_questions;
create policy assessment_questions_select on public.assessment_questions for select to authenticated using (public.assessment_can_access(assessment_id,false) or (public.is_teacher() and public.assessment_can_access(assessment_id,true)));
drop policy if exists assessment_questions_write on public.assessment_questions;
create policy assessment_questions_write on public.assessment_questions for all to authenticated using (public.assessment_can_edit(assessment_id)) with check (public.assessment_can_edit(assessment_id));
drop policy if exists assessment_options_select on public.assessment_options;
create policy assessment_options_select on public.assessment_options for select to authenticated using (exists(select 1 from public.assessment_questions q where q.id=question_id and (public.assessment_can_access(q.assessment_id,false) or (public.is_teacher() and public.assessment_can_access(q.assessment_id,true)))));
drop policy if exists assessment_options_write on public.assessment_options;
create policy assessment_options_write on public.assessment_options for all to authenticated using (exists(select 1 from public.assessment_questions q where q.id=question_id and public.assessment_can_edit(q.assessment_id))) with check (exists(select 1 from public.assessment_questions q where q.id=question_id and public.assessment_can_edit(q.assessment_id)));
drop policy if exists assessment_keys_teacher on public.assessment_question_keys;
create policy assessment_keys_teacher on public.assessment_question_keys for all to authenticated using (exists(select 1 from public.assessment_questions q where q.id=question_id and public.assessment_can_edit(q.assessment_id))) with check (exists(select 1 from public.assessment_questions q where q.id=question_id and public.assessment_can_edit(q.assessment_id)));
drop policy if exists assessment_keys_select_teacher on public.assessment_question_keys;
create policy assessment_keys_select_teacher on public.assessment_question_keys for select to authenticated using (exists(select 1 from public.assessment_questions q where q.id=question_id and public.assessment_can_access(q.assessment_id,true)));

drop policy if exists assessment_assignments_teacher on public.assessment_assignments;
create policy assessment_assignments_teacher on public.assessment_assignments for all to authenticated using (public.assessment_can_edit(assessment_id)) with check (public.assessment_can_edit(assessment_id));
drop policy if exists assessment_assignments_student on public.assessment_assignments;
create policy assessment_assignments_student on public.assessment_assignments for select to authenticated using (student_id=auth.uid() and exists(select 1 from public.assessments a where a.id=assessment_id and a.status in ('published','closed')));
drop policy if exists assessment_attempts_select on public.assessment_attempts;
create policy assessment_attempts_select on public.assessment_attempts for select to authenticated using (student_id=auth.uid() or public.assessment_attempt_access(id,false));
drop policy if exists assessment_attempts_student_insert on public.assessment_attempts;
create policy assessment_attempts_student_insert on public.assessment_attempts for insert to authenticated with check (false);
drop policy if exists assessment_answers_select on public.assessment_answers;
create policy assessment_answers_select on public.assessment_answers for select to authenticated using (public.assessment_attempt_access(attempt_id,false) or public.assessment_attempt_access(attempt_id,true));
drop policy if exists assessment_answers_write on public.assessment_answers;
create policy assessment_answers_write on public.assessment_answers for all to authenticated using (public.assessment_attempt_access(attempt_id,true)) with check (public.assessment_attempt_access(attempt_id,true));
drop policy if exists assessment_results_select on public.assessment_results;
create policy assessment_results_select on public.assessment_results for select to authenticated using (published_at is not null and exists(select 1 from public.assessment_attempts t where t.id=attempt_id and t.student_id=auth.uid()) or public.assessment_attempt_access(attempt_id,false));
drop policy if exists assessment_results_teacher_write on public.assessment_results;
create policy assessment_results_teacher_write on public.assessment_results for all to authenticated using (exists(select 1 from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=attempt_id and public.is_teacher() and a.creator_id=auth.uid())) with check (exists(select 1 from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=attempt_id and public.is_teacher() and a.creator_id=auth.uid()));
drop policy if exists assessment_feedback_select on public.assessment_feedback;
create policy assessment_feedback_select on public.assessment_feedback for select to authenticated using (public.assessment_attempt_access(attempt_id,false) or exists(select 1 from public.assessment_attempts t where t.id=attempt_id and t.student_id=auth.uid() and exists(select 1 from public.assessment_results r where r.attempt_id=t.id and r.published_at is not null)));
drop policy if exists assessment_feedback_teacher_write on public.assessment_feedback;
create policy assessment_feedback_teacher_write on public.assessment_feedback for all to authenticated using (public.is_teacher() and grader_id=auth.uid() and public.assessment_attempt_access(attempt_id,false)) with check (public.is_teacher() and grader_id=auth.uid() and public.assessment_attempt_access(attempt_id,false));
drop policy if exists assessment_logs_read on public.assessment_activity_logs;
create policy assessment_logs_read on public.assessment_activity_logs for select to authenticated using (public.is_director() or exists(select 1 from public.assessments a where a.id=assessment_id and a.creator_id=auth.uid()));
drop policy if exists assessment_logs_insert on public.assessment_activity_logs;
create policy assessment_logs_insert on public.assessment_activity_logs for insert to authenticated with check (actor_id=auth.uid() and exists(select 1 from public.assessments a where a.id=assessment_id and a.creator_id=auth.uid()));

create or replace function public.assessment_submit(p_attempt uuid) returns numeric
language plpgsql security definer set search_path=public as $$
declare v_score numeric(7,2); v_max numeric(7,2); v_assessment uuid;
begin
 select a.id,a.max_score into v_assessment,v_max from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id
 where t.id=p_attempt and t.student_id=auth.uid() and t.status='in_progress' for update of t;
 if v_assessment is null then raise exception 'ATTEMPT_CLOSED' using errcode='42501'; end if;
 select coalesce(sum(q.points),0) into v_score from public.assessment_answers an
 join public.assessment_questions q on q.id=an.question_id and q.assessment_id=v_assessment
 join public.assessment_question_keys k on k.question_id=q.id
 where an.attempt_id=p_attempt and q.question_type in ('single','multiple','boolean') and (
   (q.question_type='multiple'
    and (select coalesce(jsonb_agg(v order by v),'[]'::jsonb) from jsonb_array_elements_text(an.answer) t(v))
      = (select coalesce(jsonb_agg(v order by v),'[]'::jsonb) from jsonb_array_elements_text(k.correct_answer) t(v)))
   or (q.question_type<>'multiple' and an.answer=k.correct_answer)
 );
 update public.assessment_attempts set status='submitted',submitted_at=now(),objective_score=least(v_score,v_max) where id=p_attempt;
 insert into public.assessment_results(attempt_id,score) values(p_attempt,least(v_score,v_max)) on conflict(attempt_id) do update set score=excluded.score;
 insert into public.assessment_activity_logs(assessment_id,actor_id,action,details) values(v_assessment,auth.uid(),'submitted',jsonb_build_object('attempt_id',p_attempt));
 return least(v_score,v_max);
end $$;
revoke all on function public.assessment_submit(uuid) from public, anon;
grant execute on function public.assessment_submit(uuid) to authenticated;

create or replace function public.assessment_start(p_assessment uuid) returns public.assessment_attempts
language plpgsql security definer set search_path=public as $$
declare v_attempt public.assessment_attempts%rowtype; v_assessment public.assessments%rowtype;
begin
 if not public.is_student() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into v_assessment from public.assessments a where a.id=p_assessment and a.status='published'
  and (a.starts_at is null or a.starts_at<=now()) and (a.ends_at is null or a.ends_at>now())
  and ((a.audience_mode='class' and public.student_class()=a.class_name) or exists(select 1 from public.assessment_assignments x where x.assessment_id=a.id and x.student_id=auth.uid()));
 if not found or v_assessment.id is null then raise exception 'ASSESSMENT_NOT_AVAILABLE' using errcode='42501'; end if;
 insert into public.assessment_attempts(assessment_id,student_id) values(p_assessment,auth.uid()) on conflict(assessment_id,student_id) do nothing;
 select * into v_attempt from public.assessment_attempts where assessment_id=p_assessment and student_id=auth.uid();
 return v_attempt;
end $$;
revoke all on function public.assessment_start(uuid) from public, anon;
grant execute on function public.assessment_start(uuid) to authenticated;

create or replace function public.assessment_grade(p_attempt uuid,p_score numeric,p_feedback text default '',p_publish boolean default false,p_to_journal boolean default false) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_assessment public.assessments%rowtype; v_attempt public.assessment_attempts%rowtype; v_entry uuid;
begin
 if not public.is_teacher() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select t.* into v_attempt from public.assessment_attempts t where t.id=p_attempt and t.status='submitted' for update;
 if not found then raise exception 'ATTEMPT_NOT_SUBMITTED'; end if;
 select a.* into v_assessment from public.assessments a where a.id=v_attempt.assessment_id and a.creator_id=auth.uid();
 if not found or p_score< v_attempt.objective_score or p_score>v_assessment.max_score then raise exception 'INVALID_SCORE' using errcode='42501'; end if;
 insert into public.assessment_results(attempt_id,score,feedback,graded_by,graded_at,published_at) values(p_attempt,p_score,coalesce(p_feedback,''),auth.uid(),now(),case when p_publish then now() else null end)
 on conflict(attempt_id) do update set score=excluded.score,feedback=excluded.feedback,graded_by=excluded.graded_by,graded_at=now(),published_at=case when p_publish then now() else public.assessment_results.published_at end;
 update public.assessment_attempts set status='graded' where id=p_attempt;
 if p_to_journal then
   insert into public.journal_entries(teacher_id,student_id,subject_id,academic_year_id,class_name,term,kind,score,max_score,lesson_date,comment,created_by)
   values(auth.uid(),v_attempt.student_id,v_assessment.subject_id,public.current_academic_year(),v_assessment.class_name,v_assessment.quarter::text,case when v_assessment.assessment_type='bjb' then 'sor' else 'soch' end,p_score,v_assessment.max_score,current_date,'БЖБ/ТЖБ: '||v_assessment.title,auth.uid()) returning id into v_entry;
   update public.assessment_results set journal_entry_id=v_entry where attempt_id=p_attempt;
 end if;
 insert into public.assessment_activity_logs(assessment_id,actor_id,action,details) values(v_assessment.id,auth.uid(),'graded',jsonb_build_object('attempt_id',p_attempt,'published',p_publish,'journal_entry_id',v_entry));
 return v_entry;
end $$;
revoke all on function public.assessment_grade(uuid,numeric,text,boolean,boolean) from public, anon;
grant execute on function public.assessment_grade(uuid,numeric,text,boolean,boolean) to authenticated;

create or replace function public.assessment_emit_notification() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_assessment public.assessments%rowtype; v_title text; v_kind text; v_link text;
begin
 if tg_table_name='assessments' then
   if new.status<>'published' or (tg_op='UPDATE' and old.status='published') then return new; end if;
   v_title:=case when new.assessment_type='bjb' then 'Жаңа БЖБ жарияланды' else 'Жаңа ТЖБ жарияланды' end;
   v_link:='/bjb-tjb';
   insert into public.notifications(user_id,title,body,kind,link)
   select distinct cm.student_id,v_title,new.title||' · '||new.class_name,'task',v_link from public.class_members cm where cm.class_name=new.class_name
   on conflict do nothing;
   insert into public.notifications(user_id,title,body,kind,link)
   select p.id,v_title,new.title||' · '||new.class_name,'task','/direktor-admin/bjb-tjb' from public.profiles p where p.role='director' and not p.is_blocked;
   return new;
 end if;
 if tg_table_name='assessment_attempts' and new.status='submitted' and (tg_op='INSERT' or old.status is distinct from 'submitted') then
   select * into v_assessment from public.assessments where id=new.assessment_id;
   insert into public.notifications(user_id,title,body,kind,link) values(v_assessment.creator_id,'Оқушы жұмысын тапсырды',v_assessment.title||' · '||v_assessment.class_name,'task','/teacher/bjb-tjb');
   return new;
 end if;
 if tg_table_name='assessment_results' and new.published_at is not null and (tg_op='INSERT' or old.published_at is null) then
   insert into public.notifications(user_id,title,body,kind,link)
   select t.student_id,'БЖБ/ТЖБ нәтижесі жарияланды',a.title,'task','/bjb-tjb' from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=new.attempt_id;
   return new;
 end if;
 return new;
end $$;
drop trigger if exists assessments_publish_notification on public.assessments;
create trigger assessments_publish_notification after insert or update of status on public.assessments for each row execute function public.assessment_emit_notification();
drop trigger if exists assessment_attempt_submitted_notification on public.assessment_attempts;
create trigger assessment_attempt_submitted_notification after insert or update of status on public.assessment_attempts for each row execute function public.assessment_emit_notification();
drop trigger if exists assessment_result_notification on public.assessment_results;
create trigger assessment_result_notification after insert or update of published_at on public.assessment_results for each row execute function public.assessment_emit_notification();

grant select,insert,update,delete on public.assessments, public.assessment_questions, public.assessment_options, public.assessment_assignments, public.assessment_answers, public.assessment_results, public.assessment_feedback to authenticated;
grant select on public.assessment_attempts to authenticated;
grant select on public.assessment_question_keys, public.assessment_activity_logs to authenticated;
grant insert on public.assessment_activity_logs to authenticated;
revoke all on public.assessment_question_keys, public.assessment_activity_logs from anon;
revoke all on public.assessments,public.assessment_questions,public.assessment_options,public.assessment_question_keys,public.assessment_assignments,public.assessment_attempts,public.assessment_answers,public.assessment_results,public.assessment_feedback,public.assessment_activity_logs from anon;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('assessments','assessments',false,20971520,array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png']) on conflict(id) do nothing;
drop policy if exists assessment_files_read on storage.objects;
create policy assessment_files_read on storage.objects for select to authenticated using (bucket_id='assessments' and (public.is_director() or exists(select 1 from public.assessments a where a.id::text=split_part(name,'/',2) and (a.creator_id=auth.uid() or public.assessment_can_access(a.id,false)))));
drop policy if exists assessment_files_insert on storage.objects;
create policy assessment_files_insert on storage.objects for insert to authenticated with check (bucket_id='assessments' and split_part(name,'/',1)=auth.uid()::text and (exists(select 1 from public.assessments a where a.id::text=split_part(name,'/',2) and a.creator_id=auth.uid() and public.is_teacher()) or exists(select 1 from public.assessment_attempts t where t.student_id=auth.uid() and t.status='in_progress' and t.assessment_id::text=split_part(name,'/',2) and public.assessment_attempt_access(t.id,true))));
drop policy if exists assessment_files_update on storage.objects;
create policy assessment_files_update on storage.objects for update to authenticated using (bucket_id='assessments' and split_part(name,'/',1)=auth.uid()::text and (exists(select 1 from public.assessments a where a.id::text=split_part(name,'/',2) and a.creator_id=auth.uid()) or exists(select 1 from public.assessment_attempts t where t.student_id=auth.uid() and t.status='in_progress' and t.assessment_id::text=split_part(name,'/',2) and public.assessment_attempt_access(t.id,true)))) with check (bucket_id='assessments' and split_part(name,'/',1)=auth.uid()::text and (exists(select 1 from public.assessments a where a.id::text=split_part(name,'/',2) and a.creator_id=auth.uid()) or exists(select 1 from public.assessment_attempts t where t.student_id=auth.uid() and t.status='in_progress' and t.assessment_id::text=split_part(name,'/',2) and public.assessment_attempt_access(t.id,true))));
drop policy if exists assessment_files_delete on storage.objects;
create policy assessment_files_delete on storage.objects for delete to authenticated using (bucket_id='assessments' and split_part(name,'/',1)=auth.uid()::text and (exists(select 1 from public.assessments a where a.id::text=split_part(name,'/',2) and a.creator_id=auth.uid()) or exists(select 1 from public.assessment_attempts t where t.student_id=auth.uid() and t.status='in_progress' and t.assessment_id::text=split_part(name,'/',2) and public.assessment_attempt_access(t.id,true))));

do $$ declare t text; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['assessments','assessment_attempts','assessment_results'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then execute format('alter publication supabase_realtime add table public.%I',t); end if;
  end loop;
 end if;
end $$;
