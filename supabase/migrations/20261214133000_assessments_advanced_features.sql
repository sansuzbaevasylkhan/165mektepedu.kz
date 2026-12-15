-- Incremental, data-preserving foundation for advanced assessment features.
alter table public.assessment_attempts
  add column if not exists attempt_number smallint not null default 1 check (attempt_number between 1 and 20),
  add column if not exists extra_time_minutes integer not null default 0 check (extra_time_minutes between 0 and 1440),
  add column if not exists duration_override_minutes smallint check (duration_override_minutes between 1 and 360);

do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid='public.assessment_attempts'::regclass and contype='u'
    and pg_get_constraintdef(oid) ilike '%assessment_id%student_id%' loop
    execute format('alter table public.assessment_attempts drop constraint %I',c.conname);
  end loop;
end $$;
create unique index if not exists assessment_attempt_number_unique on public.assessment_attempts(assessment_id,student_id,attempt_number);
create index if not exists assessment_attempts_student_recent on public.assessment_attempts(student_id,assessment_id,attempt_number desc);

create table if not exists public.assessment_extra_time (
  id uuid primary key default gen_random_uuid(), attempt_id uuid not null references public.assessment_attempts(id) on delete cascade,
  granted_by uuid not null references public.profiles(id) on delete restrict,
  minutes integer not null check (minutes between 1 and 1440), reason text not null check (char_length(reason) between 1 and 1000),
  created_at timestamptz not null default now()
);
create table if not exists public.assessment_retakes (
  id uuid primary key default gen_random_uuid(), assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade, granted_by uuid not null references public.profiles(id) on delete restrict,
  reason text not null check (char_length(reason) between 1 and 1000), available_at timestamptz not null default now(),
  duration_minutes smallint check (duration_minutes between 1 and 360), created_at timestamptz not null default now(), consumed_at timestamptz
);
create index if not exists assessment_retakes_student_idx on public.assessment_retakes(student_id,available_at) where consumed_at is null;
create table if not exists public.assessment_accessibility (
  user_id uuid primary key references public.profiles(id) on delete cascade, preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(), check (jsonb_typeof(preferences)='object')
);
create table if not exists public.assessment_audit_logs (
  id bigint generated always as identity primary key, actor_id uuid references public.profiles(id) on delete set null,
  assessment_id uuid references public.assessments(id) on delete set null, attempt_id uuid references public.assessment_attempts(id) on delete set null,
  action text not null, old_value jsonb not null default '{}'::jsonb, new_value jsonb not null default '{}'::jsonb,
  reason text not null default '', created_at timestamptz not null default now()
);
create index if not exists assessment_audit_recent on public.assessment_audit_logs(created_at desc);

-- Linked parents may view only published assessments and released results for their own children.
create or replace function public.assessment_can_access(p_assessment uuid, p_write boolean default false) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.assessments a where a.id=p_assessment and (
   (public.is_teacher() and a.creator_id=auth.uid() and (not p_write or public.teacher_can_teach(a.subject_id,a.class_name)))
   or (not p_write and public.is_director())
   or (not p_write and public.is_student() and a.status in ('published','closed') and ((a.audience_mode='class' and public.student_class()=a.class_name) or exists(select 1 from public.assessment_assignments x where x.assessment_id=a.id and x.student_id=auth.uid())))
   or (not p_write and a.status in ('published','closed') and (
     (a.audience_mode='class' and exists(select 1 from public.class_members cm where cm.class_name=a.class_name and public.is_parent_of(cm.student_id)))
     or exists(select 1 from public.assessment_assignments x join public.class_members cm on cm.student_id=x.student_id where x.assessment_id=a.id and public.is_parent_of(cm.student_id))
   ))
 ))
$$;
create or replace function public.assessment_attempt_access(p_attempt uuid, p_write boolean default false) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=p_attempt and (
   (not p_write and (public.is_director() or (public.is_teacher() and a.creator_id=auth.uid())))
   or (t.student_id=auth.uid() and (not p_write or (t.status='in_progress' and now()<t.started_at+make_interval(mins=>coalesce(t.duration_override_minutes,a.duration_minutes)+t.extra_time_minutes) and (a.ends_at is null or now()<a.ends_at))))
 ))
$$;
drop policy if exists assessment_attempts_select on public.assessment_attempts;
create policy assessment_attempts_select on public.assessment_attempts for select to authenticated using (
 student_id=auth.uid() or public.assessment_attempt_access(id,false) or public.is_parent_of(student_id)
);
drop policy if exists assessment_results_select on public.assessment_results;
create policy assessment_results_select on public.assessment_results for select to authenticated using (
 (published_at is not null and exists(select 1 from public.assessment_attempts t where t.id=attempt_id and (t.student_id=auth.uid() or public.is_parent_of(t.student_id))))
 or public.assessment_attempt_access(attempt_id,false));

create or replace function public.assessment_start(p_assessment uuid) returns public.assessment_attempts
language plpgsql security definer set search_path=public as $$
declare v_attempt public.assessment_attempts%rowtype; v_assessment public.assessments%rowtype; v_retake public.assessment_retakes%rowtype; v_no smallint;
begin
 if not public.is_student() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into v_assessment from public.assessments a where a.id=p_assessment and a.status='published'
  and (a.starts_at is null or a.starts_at<=now()) and (a.ends_at is null or a.ends_at>now())
  and ((a.audience_mode='class' and public.student_class()=a.class_name) or exists(select 1 from public.assessment_assignments x where x.assessment_id=a.id and x.student_id=auth.uid()));
 if not found then raise exception 'ASSESSMENT_NOT_AVAILABLE' using errcode='42501'; end if;
 select * into v_attempt from public.assessment_attempts where assessment_id=p_assessment and student_id=auth.uid() order by attempt_number desc limit 1;
 if found and v_attempt.status='in_progress' then return v_attempt; end if;
 if not found then
   insert into public.assessment_attempts(assessment_id,student_id,attempt_number) values(p_assessment,auth.uid(),1) returning * into v_attempt;
   return v_attempt;
 end if;
 select * into v_retake from public.assessment_retakes where assessment_id=p_assessment and student_id=auth.uid() and consumed_at is null and available_at<=now() order by available_at limit 1 for update;
 if not found then raise exception 'RETAKE_NOT_ALLOWED' using errcode='42501'; end if;
 v_no:=v_attempt.attempt_number+1;
 if v_no>20 then raise exception 'RETAKE_LIMIT'; end if;
 update public.assessment_retakes set consumed_at=now() where id=v_retake.id;
 insert into public.assessment_attempts(assessment_id,student_id,attempt_number,duration_override_minutes) values(p_assessment,auth.uid(),v_no,v_retake.duration_minutes) returning * into v_attempt;
 return v_attempt;
end $$;
revoke all on function public.assessment_start(uuid) from public,anon;
grant execute on function public.assessment_start(uuid) to authenticated;

create or replace function public.assessment_submit(p_attempt uuid) returns numeric
language plpgsql security definer set search_path=public as $$
declare v_score numeric(7,2); v_max numeric(7,2); v_assessment uuid;
begin
 select a.id,a.max_score into v_assessment,v_max
 from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id
 where t.id=p_attempt and t.student_id=auth.uid() and t.status='in_progress' for update of t;
 if v_assessment is null then raise exception 'ATTEMPT_CLOSED' using errcode='42501'; end if;
 select coalesce(sum(q.points),0) into v_score from public.assessment_answers an join public.assessment_questions q on q.id=an.question_id and q.assessment_id=v_assessment
 join public.assessment_question_keys k on k.question_id=q.id where an.attempt_id=p_attempt and q.question_type in ('single','multiple','boolean') and
 ((q.question_type='multiple' and (select coalesce(jsonb_agg(v order by v),'[]'::jsonb) from jsonb_array_elements_text(an.answer) t(v))=(select coalesce(jsonb_agg(v order by v),'[]'::jsonb) from jsonb_array_elements_text(k.correct_answer) t(v))) or (q.question_type<>'multiple' and an.answer=k.correct_answer));
 update public.assessment_attempts set status='submitted',submitted_at=now(),objective_score=least(v_score,v_max) where id=p_attempt;
 insert into public.assessment_results(attempt_id,score) values(p_attempt,least(v_score,v_max)) on conflict(attempt_id) do update set score=excluded.score;
 insert into public.assessment_activity_logs(assessment_id,actor_id,action,details) values(v_assessment,auth.uid(),'submitted',jsonb_build_object('attempt_id',p_attempt));
 insert into public.assessment_audit_logs(actor_id,assessment_id,attempt_id,action) values(auth.uid(),v_assessment,p_attempt,'submitted');
 return least(v_score,v_max);
end $$;
revoke all on function public.assessment_submit(uuid) from public,anon;
grant execute on function public.assessment_submit(uuid) to authenticated;

alter table public.assessment_extra_time enable row level security;
alter table public.assessment_retakes enable row level security;
alter table public.assessment_accessibility enable row level security;
alter table public.assessment_audit_logs enable row level security;
drop policy if exists assessment_extra_time_read on public.assessment_extra_time;
create policy assessment_extra_time_read on public.assessment_extra_time for select to authenticated using (
 exists(select 1 from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=attempt_id and
  (t.student_id=auth.uid() or a.creator_id=auth.uid() or public.is_director())));
drop policy if exists assessment_retakes_read on public.assessment_retakes;
create policy assessment_retakes_read on public.assessment_retakes for select to authenticated using (
 student_id=auth.uid() or granted_by=auth.uid() or public.is_director());
drop policy if exists assessment_accessibility_self on public.assessment_accessibility;
create policy assessment_accessibility_self on public.assessment_accessibility for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists assessment_audit_read on public.assessment_audit_logs;
create policy assessment_audit_read on public.assessment_audit_logs for select to authenticated using (
 public.is_director() or actor_id=auth.uid() or exists(select 1 from public.assessments a where a.id=assessment_id and a.creator_id=auth.uid()));
revoke insert,update,delete on public.assessment_audit_logs from authenticated, anon;
revoke all on public.assessment_extra_time,public.assessment_retakes from anon;
grant select on public.assessment_extra_time,public.assessment_retakes,public.assessment_audit_logs to authenticated;
grant select,insert,update,delete on public.assessment_accessibility to authenticated;

create or replace function public.assessment_grant_extra_time(p_attempt uuid,p_minutes integer,p_reason text) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_a public.assessments%rowtype; v_t public.assessment_attempts%rowtype;
begin
 if not public.is_teacher() or p_minutes not between 1 and 1440 or length(trim(p_reason)) not between 1 and 1000 then raise exception 'FORBIDDEN_OR_INVALID' using errcode='42501'; end if;
 select t.* into v_t from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=p_attempt and t.status='in_progress' and a.creator_id=auth.uid() for update of t;
 if not found then raise exception 'ATTEMPT_NOT_ACTIVE' using errcode='42501'; end if;
 insert into public.assessment_extra_time(attempt_id,granted_by,minutes,reason) values(p_attempt,auth.uid(),p_minutes,trim(p_reason)) returning id into v_id;
 update public.assessment_attempts set extra_time_minutes=extra_time_minutes+p_minutes where id=p_attempt;
 insert into public.assessment_audit_logs(actor_id,assessment_id,attempt_id,action,new_value,reason) values(auth.uid(),v_t.assessment_id,p_attempt,'extra_time',jsonb_build_object('minutes',p_minutes),trim(p_reason));
 insert into public.notifications(user_id,title,body,kind,link) values(v_t.student_id,'Қосымша уақыт берілді',p_minutes||' минут қосылды. Себебі: '||trim(p_reason),'task','/bjb-tjb');
 return v_id;
end $$;
revoke all on function public.assessment_grant_extra_time(uuid,integer,text) from public,anon;
grant execute on function public.assessment_grant_extra_time(uuid,integer,text) to authenticated;

create or replace function public.assessment_allow_retake(p_assessment uuid,p_student uuid,p_reason text,p_available_at timestamptz default now(),p_duration integer default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_a public.assessments%rowtype;
begin
 if not public.is_teacher() or length(trim(p_reason)) not between 1 and 1000 then raise exception 'FORBIDDEN_OR_INVALID' using errcode='42501'; end if;
 select * into v_a from public.assessments where id=p_assessment and creator_id=auth.uid() and public.teacher_can_teach(subject_id,class_name);
 if not found or not exists(select 1 from public.class_members where class_name=v_a.class_name and student_id=p_student) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 insert into public.assessment_retakes(assessment_id,student_id,granted_by,reason,available_at,duration_minutes)
 values(p_assessment,p_student,auth.uid(),trim(p_reason),coalesce(p_available_at,now()),p_duration) returning id into v_id;
 insert into public.assessment_audit_logs(actor_id,assessment_id,action,new_value,reason) values(auth.uid(),p_assessment,'retake_granted',jsonb_build_object('student_id',p_student,'available_at',p_available_at,'duration_minutes',p_duration),trim(p_reason));
 insert into public.notifications(user_id,title,body,kind,link) values(p_student,'Қайта тапсыруға рұқсат берілді',v_a.title||' · '||trim(p_reason),'task','/bjb-tjb');
 return v_id;
end $$;
revoke all on function public.assessment_allow_retake(uuid,uuid,text,timestamptz,integer) from public,anon;
grant execute on function public.assessment_allow_retake(uuid,uuid,text,timestamptz,integer) to authenticated;

create or replace function public.assessment_save_accessibility(p_preferences jsonb) returns void
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or jsonb_typeof(p_preferences)<>'object' or pg_column_size(p_preferences)>4096 then raise exception 'INVALID_PREFERENCES'; end if;
 insert into public.assessment_accessibility(user_id,preferences,updated_at) values(auth.uid(),p_preferences,now())
 on conflict(user_id) do update set preferences=excluded.preferences,updated_at=now();
end $$;
revoke all on function public.assessment_save_accessibility(jsonb) from public,anon;
grant execute on function public.assessment_save_accessibility(jsonb) to authenticated;

do $$ declare t text; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['assessment_extra_time','assessment_retakes','assessment_audit_logs'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end $$;
