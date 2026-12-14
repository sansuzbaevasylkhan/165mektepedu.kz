-- Қатысу есебі, себеп/анықтама және мұғалімге сабақ алдындағы еске салу.
alter table public.lesson_attendance
  add column if not exists attachment_path text not null default '';

create or replace function public.journal_get(
  p_subject uuid, p_class text, p_term text default '1', p_date date default current_date
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_term text := case when p_term in ('1','2','3','4') then p_term else '1' end;
begin
  if not public.teacher_can_teach(p_subject, p_class) then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'subject_id', p_subject, 'class_name', p_class, 'term', v_term, 'date', p_date,
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'student_id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name,
        'grades', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', j.id, 'kind', j.kind, 'score', j.score,
            'max_score', j.max_score, 'date', j.lesson_date, 'comment', j.comment,
            'teacher_id', j.teacher_id
          ) order by j.lesson_date, j.created_at)
          from public.journal_entries j where j.student_id = pr.id and j.subject_id = p_subject
            and j.class_name = p_class and j.term = v_term
        ), '[]'::jsonb),
        'average', (select round(avg(j.score), 2) from public.journal_entries j
          where j.student_id = pr.id and j.subject_id = p_subject
            and j.class_name = p_class and j.term = v_term),
        'attendance', (select jsonb_build_object('status', la.status, 'note', la.note,
            'attachment_path', la.attachment_path)
          from public.lesson_attendance la where la.student_id = pr.id and la.subject_id = p_subject
            and la.class_name = p_class and la.lesson_date = p_date limit 1)
      ) order by pr.last_name, pr.first_name)
      from public.class_members cm join public.profiles pr on pr.id = cm.student_id
      where cm.class_name = p_class and cm.academic_year_id = public.current_academic_year()
    ), '[]'::jsonb)
  );
end $$;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('attendance-documents', 'attendance-documents', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp'];

drop policy if exists attendance_docs_insert on storage.objects;
create policy attendance_docs_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'attendance-documents'
  and public.is_active()
  and (storage.foldername(name))[1] = auth.uid()::text
  and case when (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    then public.teacher_has_student(((storage.foldername(name))[2])::uuid)
      or public.is_parent_of(((storage.foldername(name))[2])::uuid)
    else false end
);

drop policy if exists attendance_docs_select on storage.objects;
create policy attendance_docs_select on storage.objects for select to authenticated
using (
  bucket_id = 'attendance-documents'
  and public.is_active()
  and case when (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
    then (storage.foldername(name))[1] = auth.uid()::text
      or public.teacher_has_student(((storage.foldername(name))[2])::uuid)
      or public.is_parent_of(((storage.foldername(name))[2])::uuid)
      or auth.uid() = ((storage.foldername(name))[2])::uuid
    else false end
);

-- Мұғалім журналдан себепті және жеке файлды да сақтай алады.
create or replace function public.lesson_attendance_save(
  p_subject uuid, p_class text, p_date date, p_start time, p_entries jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_student uuid; v_status text; v_path text;
begin
  if not public.teacher_can_teach(p_subject, p_class) then raise exception 'FORBIDDEN'; end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then raise exception 'INVALID_DATA'; end if;
  for e in select * from jsonb_array_elements(p_entries) loop
    v_student := nullif(e->>'student_id','')::uuid;
    v_status := coalesce(e->>'status','present');
    v_path := left(coalesce(e->>'attachment_path',''), 500);
    if v_student is null then continue; end if;
    if v_status not in ('present','late','excused','absent') then raise exception 'INVALID_STATUS'; end if;
    if not exists (select 1 from public.class_members
      where student_id = v_student and class_name = p_class
        and academic_year_id = public.current_academic_year()) then continue; end if;
    if v_path <> '' and (storage.foldername(v_path))[1] <> auth.uid()::text then
      raise exception 'INVALID_ATTACHMENT';
    end if;
    insert into public.lesson_attendance(
      teacher_id, student_id, subject_id, academic_year_id, class_name,
      lesson_date, start_time, status, note, attachment_path, created_by
    ) values (
      auth.uid(), v_student, p_subject, public.current_academic_year(), p_class,
      p_date, p_start, v_status, left(coalesce(e->>'note',''),300), v_path, auth.uid()
    ) on conflict (student_id, subject_id, class_name, lesson_date) do update
      set status = excluded.status, note = excluded.note,
          attachment_path = excluded.attachment_path,
          start_time = excluded.start_time, teacher_id = excluded.teacher_id,
          updated_at = now();
  end loop;
end $$;

-- Ата-ана келмеу себебін жіберіп, дәлел файлын тіркей алады.
create or replace function public.attendance_excuse_submit(
  p_attendance uuid, p_note text, p_attachment_path text default ''
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_student uuid;
  v_teacher uuid;
  v_subject uuid;
  v_class text;
  v_date date;
  v_path text := coalesce(p_attachment_path, '');
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  select student_id, teacher_id, subject_id, class_name, lesson_date
    into v_student, v_teacher, v_subject, v_class, v_date
    from public.lesson_attendance where id = p_attendance;
  if v_student is null then raise exception 'NOT_FOUND'; end if;
  if not public.is_parent_of(v_student) then raise exception 'FORBIDDEN'; end if;
  if char_length(btrim(coalesce(p_note,''))) < 2 or char_length(p_note) > 300 then
    raise exception 'INVALID_NOTE';
  end if;
  if v_path <> '' and ((storage.foldername(v_path))[1] <> auth.uid()::text
      or (storage.foldername(v_path))[2] <> v_student::text) then
    raise exception 'INVALID_ATTACHMENT';
  end if;
  update public.lesson_attendance
     set status = 'excused', note = btrim(p_note), attachment_path = v_path, updated_at = now()
   where id = p_attendance and status in ('absent','late');
  if not found then raise exception 'NOT_ELIGIBLE'; end if;
  insert into public.notifications(user_id, title, body, kind, link)
  values (v_teacher, 'Ата-ана келмеу себебін жіберді', left(btrim(p_note), 500), 'system',
    '/teacher/journal?subject=' || v_subject || '&class=' || replace(v_class, ' ', '%20')
      || '&date=' || v_date || '&student=' || v_student);
end $$;

create or replace function public.attendance_report(
  p_student uuid, p_from date, p_to date
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_student uuid := coalesce(p_student, auth.uid()); v_result jsonb;
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not (auth.uid() = v_student or public.is_parent_of(v_student)
          or public.teacher_has_student(v_student) or public.is_admin()) then
    raise exception 'FORBIDDEN';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'INVALID_PERIOD';
  end if;
  select jsonb_build_object(
    'student_id', v_student, 'from', p_from, 'to', p_to,
    'total', count(*) filter (where status <> 'excused'),
    'present', count(*) filter (where status = 'present'),
    'late', count(*) filter (where status = 'late'),
    'excused', count(*) filter (where status = 'excused'),
    'absent', count(*) filter (where status = 'absent'),
    'percent', coalesce(round(100.0 * count(*) filter (where status in ('present','late'))
      / nullif(count(*) filter (where status <> 'excused'),0), 1), 0),
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', la.id, 'date', la.lesson_date, 'start_time', la.start_time,
      'status', la.status, 'note', la.note, 'attachment_path', la.attachment_path,
      'subject_title', s.title, 'class_name', la.class_name
    ) order by la.lesson_date desc, la.start_time desc) , '[]'::jsonb)
  ) into v_result
  from public.lesson_attendance la
  join public.subjects s on s.id = la.subject_id
  where la.student_id = v_student and la.lesson_date between p_from and p_to;
  return v_result;
end $$;

create table if not exists public.attendance_reminder_log (
  timetable_id uuid not null references public.timetable(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  lesson_date date not null,
  created_at timestamptz not null default now(),
  primary key (timetable_id, lesson_date)
);

create or replace function public.dispatch_attendance_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare v_now timestamp := now() at time zone 'Asia/Oral'; v_count integer;
begin
  with due as (
    insert into public.attendance_reminder_log(timetable_id, teacher_id, lesson_date)
    select t.id, t.teacher_id, d.lesson_date
      from public.timetable t
      cross join lateral (values (v_now::date), (v_now::date + 1)) as d(lesson_date)
     where t.weekday = extract(isodow from d.lesson_date)::smallint
       and d.lesson_date + t.start_time >= v_now
       and d.lesson_date + t.start_time < v_now + interval '6 minutes'
       and exists (select 1 from public.profiles p where p.id = t.teacher_id and not p.is_blocked)
    on conflict do nothing
    returning timetable_id, teacher_id
  )
  insert into public.notifications(user_id, title, body, kind, link)
  select d.teacher_id, 'Сабақ басталуға жақын',
         format('%s · %s сыныбы · %s', s.title, t.class_name, to_char(t.start_time,'HH24:MI')),
         'system', '/teacher/journal?subject=' || t.subject_id || '&class=' || replace(t.class_name, ' ', '%20')
    from due d join public.timetable t on t.id = d.timetable_id
    join public.subjects s on s.id = t.subject_id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create extension if not exists pg_cron;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'attendance-lesson-reminders';
    perform cron.schedule('attendance-lesson-reminders', '* * * * *',
      'select public.dispatch_attendance_reminders()');
  end if;
exception when undefined_table or undefined_function or insufficient_privilege then
  raise notice 'pg_cron is unavailable; run dispatch_attendance_reminders() from a scheduled job.';
end $$;

revoke all on function public.attendance_excuse_submit(uuid,text,text) from public, anon;
revoke all on function public.attendance_report(uuid,date,date) from public, anon;
revoke all on function public.dispatch_attendance_reminders() from public, anon, authenticated;
grant execute on function public.attendance_excuse_submit(uuid,text,text) to authenticated;
grant execute on function public.attendance_report(uuid,date,date) to authenticated;

