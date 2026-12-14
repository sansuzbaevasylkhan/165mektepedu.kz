-- =====================================================================
-- 165 MEKTEP — SCHOOL ANALYTICS (директордың аналитикалық орталығы)
-- Additive migration. Барлық сандар нақты кестелерден есептеледі.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. КЕСТЕЛЕР
-- ---------------------------------------------------------------------
create table if not exists public.analytics_snapshots (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (char_length(kind) between 2 and 40),
  period_from date not null,
  period_to date not null,
  class_name text not null default '',
  subject_id uuid references public.subjects(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (period_to >= period_from)
);
create index if not exists analytics_snapshots_kind_idx
  on public.analytics_snapshots(kind, created_at desc);

create table if not exists public.school_reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('students','teachers','classes','attendance','grades','unt','overview')),
  format text not null default 'csv' check (format in ('pdf','excel','csv')),
  title text not null check (char_length(title) between 1 and 200),
  period_from date not null,
  period_to date not null,
  class_name text not null default '',
  subject_id uuid references public.subjects(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (period_to >= period_from)
);
create index if not exists school_reports_created_idx
  on public.school_reports(created_at desc);

alter table public.analytics_snapshots enable row level security;
alter table public.school_reports enable row level security;

drop policy if exists analytics_snapshots_select on public.analytics_snapshots;
create policy analytics_snapshots_select on public.analytics_snapshots
  for select to authenticated using (public.is_director() or public.is_admin());

drop policy if exists school_reports_select on public.school_reports;
create policy school_reports_select on public.school_reports
  for select to authenticated using (public.is_director() or public.is_admin());

revoke insert, update, delete on public.analytics_snapshots from authenticated, anon;
revoke insert, update, delete on public.school_reports from authenticated, anon;
revoke all on public.analytics_snapshots from anon;
revoke all on public.school_reports from anon;
grant select on public.analytics_snapshots to authenticated;
grant select on public.school_reports to authenticated;

-- ---------------------------------------------------------------------
-- 2. БАСҚАРУ РҰҚСАТЫ
-- ---------------------------------------------------------------------
create or replace function public.analytics_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_director() or (public.is_admin() and public.teacher_admin_has('view'));
$$;

-- ---------------------------------------------------------------------
-- 3. НЕГІЗГІ АНАЛИТИКА
-- ---------------------------------------------------------------------
create or replace function public.school_analytics(
  p_from date default null,
  p_to date default null,
  p_class text default '',
  p_subject uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := coalesce(p_from, date_trunc('month', current_date)::date);
  v_to date := coalesce(p_to, current_date);
  v_class text := btrim(coalesce(p_class,''));
  v_subject uuid := p_subject;
  v_json jsonb;
  v_students int; v_teachers int; v_classes int; v_lessons_today int;
  v_att_total int; v_att_ok int; v_att_pct numeric;
  v_t_att_total int; v_t_att_ok int; v_t_att_pct numeric;
  v_avg_percent numeric; v_gpa numeric;
  v_unt_avg numeric; v_unt_max numeric; v_unt_attempts int;
begin
  if not (public.is_director() or (public.is_admin() and public.teacher_admin_has('view'))) then
    if public.is_teacher() then
      if v_class = '' or not public.teacher_has_class(v_class) then raise exception 'FORBIDDEN'; end if;
    else
      raise exception 'FORBIDDEN';
    end if;
  end if;
  if v_to < v_from then raise exception 'INVALID_PERIOD'; end if;
  if v_to - v_from > 366 then raise exception 'PERIOD_TOO_LONG'; end if;

  select count(*) into v_students
  from public.profiles p
  where p.role = 'student' and not p.is_blocked
    and (v_class = '' or exists (
      select 1 from public.class_members cm
      where cm.student_id = p.id and cm.class_name = v_class));

  select count(*) into v_teachers
  from public.profiles p
  where p.role = 'teacher' and not p.is_blocked;

  select count(distinct cm.class_name) into v_classes
  from public.class_members cm
  where (v_class = '' or cm.class_name = v_class);

  select count(*) into v_lessons_today
  from public.timetable t
  where t.weekday = extract(isodow from current_date)
    and (v_class = '' or t.class_name = v_class)
    and (v_subject is null or t.subject_id = v_subject);

  select count(*), count(*) filter (where la.status in ('present','late'))
  into v_att_total, v_att_ok
  from public.lesson_attendance la
  where la.lesson_date between v_from and v_to
    and (v_class = '' or la.class_name = v_class)
    and (v_subject is null or la.subject_id = v_subject);
  v_att_pct := case when v_att_total > 0 then round(v_att_ok * 100.0 / v_att_total, 1) else 0 end;

  select count(*) filter (where ta.status <> 'leave'),
         count(*) filter (where ta.status in ('present','late'))
  into v_t_att_total, v_t_att_ok
  from public.teacher_attendance ta
  where ta.work_date between v_from and v_to;
  v_t_att_pct := case when v_t_att_total > 0 then round(v_t_att_ok * 100.0 / v_t_att_total, 1) else 0 end;

  select round(avg(je.score / je.max_score * 100), 1)
  into v_avg_percent
  from public.journal_entries je
  where je.lesson_date between v_from and v_to
    and (v_class = '' or je.class_name = v_class)
    and (v_subject is null or je.subject_id = v_subject);

  v_gpa := case when v_avg_percent is null then null else round(v_avg_percent / 20.0, 2) end;

  select round(avg(ta.percent), 1), max(ta.percent), count(*)
  into v_unt_avg, v_unt_max, v_unt_attempts
  from public.test_attempts ta
  join public.lessons l on l.id = ta.lesson_id
  where ta.created_at::date between v_from and v_to
    and (v_subject is null or l.subject_id = v_subject)
    and (v_class = '' or public.student_class(ta.user_id) = v_class);

  -- Сыныптар бойынша
  select coalesce(jsonb_agg(jsonb_build_object(
      'class_name', c.class_name,
      'students', c.students,
      'avg_percent', cg.pct,
      'gpa', case when cg.pct is null then null else round(cg.pct / 20.0, 2) end,
      'attendance', ca.pct
    ) order by c.class_name), '[]'::jsonb)
  into v_json
  from (
    select cm.class_name, count(distinct cm.student_id)::int as students
    from public.class_members cm
    where (v_class = '' or cm.class_name = v_class)
    group by cm.class_name
  ) c
  left join lateral (
    select round(avg(je.score / je.max_score * 100), 1) as pct
    from public.journal_entries je
    where je.class_name = c.class_name
      and je.lesson_date between v_from and v_to
      and (v_subject is null or je.subject_id = v_subject)
  ) cg on true
  left join lateral (
    select round(count(*) filter (where la.status in ('present','late')) * 100.0 / nullif(count(*),0), 1) as pct
    from public.lesson_attendance la
    where la.class_name = c.class_name
      and la.lesson_date between v_from and v_to
      and (v_subject is null or la.subject_id = v_subject)
  ) ca on true;

  declare
    v_classes_json jsonb := v_json;
    v_subjects jsonb;
    v_top jsonb;
    v_risk jsonb;
    v_teachers_json jsonb;
    v_unt_by_subject jsonb;
    v_unt_by_class jsonb;
    v_unt_recent jsonb;
    v_breakdown jsonb;
    v_trend jsonb;
  begin
    -- Пәндер бойынша орташа
    select coalesce(jsonb_agg(jsonb_build_object(
        'subject', s.title, 'avg_percent', s.avg_pct, 'entries', s.entries
      ) order by s.avg_pct desc nulls last), '[]'::jsonb)
    into v_subjects
    from (
      select je.subject_id,
             round(avg(je.score / je.max_score * 100), 1) as avg_pct,
             count(*)::int as entries
      from public.journal_entries je
      where je.lesson_date between v_from and v_to
        and (v_class = '' or je.class_name = v_class)
        and (v_subject is null or je.subject_id = v_subject)
      group by je.subject_id
    ) x
    join public.subjects s on s.id = x.subject_id;

    -- Үздік оқушылар
    select coalesce(jsonb_agg(jsonb_build_object(
        'student_id', x.student_id, 'name', x.name,
        'class_name', x.class_name, 'avg_percent', x.pct, 'entries', x.entries
      ) order by x.pct desc), '[]'::jsonb)
    into v_top
    from (
      select je.student_id,
             btrim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')) as name,
             coalesce(public.student_class(je.student_id), max(je.class_name)) as class_name,
             round(avg(je.score / je.max_score * 100), 1) as pct,
             count(*)::int as entries
      from public.journal_entries je
      join public.profiles p on p.id = je.student_id
      where je.lesson_date between v_from and v_to
        and (v_class = '' or je.class_name = v_class)
        and (v_subject is null or je.subject_id = v_subject)
      group by je.student_id, p.first_name, p.last_name
      having count(*) >= 1
      order by pct desc
      limit 10
    ) x;

    -- Қосымша қолдау қажет оқушылар
    select coalesce(jsonb_agg(jsonb_build_object(
        'student_id', x.id, 'name', x.name, 'class_name', x.class_name,
        'avg_percent', x.pct, 'attendance', x.att
      ) order by x.pct nulls first), '[]'::jsonb)
    into v_risk
    from (
      select p.id,
             btrim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')) as name,
             coalesce(public.student_class(p.id),'') as class_name,
             g.pct, a.pct as att
      from public.profiles p
      left join lateral (
        select round(avg(je.score / je.max_score * 100), 1) as pct
        from public.journal_entries je
        where je.student_id = p.id and je.lesson_date between v_from and v_to
          and (v_subject is null or je.subject_id = v_subject)
      ) g on true
      left join lateral (
        select round(count(*) filter (where la.status in ('present','late')) * 100.0 / nullif(count(*),0), 1) as pct
        from public.lesson_attendance la
        where la.student_id = p.id and la.lesson_date between v_from and v_to
          and (v_subject is null or la.subject_id = v_subject)
      ) a on true
      where p.role = 'student' and not p.is_blocked
        and (v_class = '' or public.student_class(p.id) = v_class)
        and (coalesce(g.pct, 100) < 60 or coalesce(a.pct, 100) < 75)
      order by coalesce(g.pct, 0) asc
      limit 20
    ) x;

    -- Мұғалімдер
    select coalesce(jsonb_agg(jsonb_build_object(
        'teacher_id', x.id, 'name', x.name,
        'lessons', x.lessons, 'assignments', x.assignments,
        'checked', x.checked, 'pending', x.pending,
        'attendance', x.att, 'absent_days', x.absent_days
      ) order by x.name), '[]'::jsonb)
    into v_teachers_json
    from (
      select p.id,
             btrim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')) as name,
             (select count(distinct (je.lesson_date, je.class_name, je.subject_id))
                from public.journal_entries je
                where je.teacher_id = p.id and je.lesson_date between v_from and v_to
                  and (v_subject is null or je.subject_id = v_subject))::int as lessons,
             (select count(*) from public.assignments a
                where a.teacher_id = p.id and a.created_at::date between v_from and v_to
                  and (v_subject is null or a.subject_id = v_subject))::int as assignments,
             (select count(*) from public.assignment_submissions s
                join public.assignments a on a.id = s.assignment_id
                where a.teacher_id = p.id and s.checked_at::date between v_from and v_to)::int as checked,
             (select count(*) from public.assignment_submissions s
                join public.assignments a on a.id = s.assignment_id
                where a.teacher_id = p.id and s.status in ('submitted','late') and s.checked_at is null)::int as pending,
             (select round(count(*) filter (where ta.status in ('present','late')) * 100.0 / nullif(count(*),0), 1)
                from public.teacher_attendance ta
                where ta.teacher_id = p.id and ta.work_date between v_from and v_to and ta.status <> 'leave') as att,
             (select count(*) from public.teacher_attendance ta
                where ta.teacher_id = p.id and ta.work_date between v_from and v_to and ta.status = 'absent')::int as absent_days
      from public.profiles p
      where p.role = 'teacher' and not p.is_blocked
        and (v_class = '' or exists (
          select 1 from public.teacher_assignments t
          where t.teacher_id = p.id and v_class = any(t.classes)))
    ) x;

    -- ҰБТ дайындық тесттері
    select coalesce(jsonb_agg(jsonb_build_object(
        'subject', x.subject, 'avg_percent', x.avg_pct, 'best_percent', x.best_pct, 'attempts', x.attempts
      ) order by x.avg_pct desc nulls last), '[]'::jsonb)
    into v_unt_by_subject
    from (
      select s.title as subject,
             round(avg(ta.percent), 1) as avg_pct,
             max(ta.percent) as best_pct,
             count(*)::int as attempts
      from public.test_attempts ta
      join public.lessons l on l.id = ta.lesson_id
      join public.subjects s on s.id = l.subject_id
      where ta.created_at::date between v_from and v_to
        and (v_subject is null or l.subject_id = v_subject)
        and (v_class = '' or public.student_class(ta.user_id) = v_class)
      group by s.title
    ) x;

    select coalesce(jsonb_agg(jsonb_build_object(
        'class_name', coalesce(x.cls,'—'), 'avg_percent', x.avg_pct, 'attempts', x.attempts
      ) order by x.avg_pct desc nulls last), '[]'::jsonb)
    into v_unt_by_class
    from (
      select nullif(public.student_class(ta.user_id),'') as cls,
             round(avg(ta.percent), 1) as avg_pct,
             count(*)::int as attempts
      from public.test_attempts ta
      join public.lessons l on l.id = ta.lesson_id
      where ta.created_at::date between v_from and v_to
        and (v_subject is null or l.subject_id = v_subject)
        and (v_class = '' or public.student_class(ta.user_id) = v_class)
      group by 1
    ) x;

    select coalesce(jsonb_agg(jsonb_build_object(
        'student', x.name, 'subject', x.subject, 'percent', x.percent, 'created_at', x.created_at
      ) order by x.created_at desc), '[]'::jsonb)
    into v_unt_recent
    from (
      select btrim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')) as name,
             s.title as subject, ta.percent, ta.created_at
      from public.test_attempts ta
      join public.profiles p on p.id = ta.user_id
      join public.lessons l on l.id = ta.lesson_id
      join public.subjects s on s.id = l.subject_id
      where ta.created_at::date between v_from and v_to
        and (v_subject is null or l.subject_id = v_subject)
        and (v_class = '' or public.student_class(ta.user_id) = v_class)
      order by ta.created_at desc
      limit 10
    ) x;

    -- Қатысу құрылымы (pie)
    select coalesce(jsonb_object_agg(x.status, x.cnt), '{}'::jsonb)
    into v_breakdown
    from (
      select la.status, count(*)::int as cnt
      from public.lesson_attendance la
      where la.lesson_date between v_from and v_to
        and (v_class = '' or la.class_name = v_class)
        and (v_subject is null or la.subject_id = v_subject)
      group by la.status
    ) x;

    -- Айлық тренд
    select coalesce(jsonb_agg(jsonb_build_object(
        'month', to_char(m.month, 'YYYY-MM'),
        'avg_percent', g.pct,
        'attendance', a.pct,
        'tests', t.pct
      ) order by m.month), '[]'::jsonb)
    into v_trend
    from generate_series(date_trunc('month', v_from), date_trunc('month', v_to), interval '1 month') as m(month)
    left join lateral (
      select round(avg(je.score / je.max_score * 100), 1) as pct
      from public.journal_entries je
      where je.lesson_date between greatest(v_from, m.month::date)
            and least(v_to, (m.month + interval '1 month - 1 day')::date)
        and (v_class = '' or je.class_name = v_class)
        and (v_subject is null or je.subject_id = v_subject)
    ) g on true
    left join lateral (
      select round(count(*) filter (where la.status in ('present','late')) * 100.0 / nullif(count(*),0), 1) as pct
      from public.lesson_attendance la
      where la.lesson_date between greatest(v_from, m.month::date)
            and least(v_to, (m.month + interval '1 month - 1 day')::date)
        and (v_class = '' or la.class_name = v_class)
        and (v_subject is null or la.subject_id = v_subject)
    ) a on true
    left join lateral (
      select round(avg(ta.percent), 1) as pct
      from public.test_attempts ta
      join public.lessons l on l.id = ta.lesson_id
      where ta.created_at::date between greatest(v_from, m.month::date)
            and least(v_to, (m.month + interval '1 month - 1 day')::date)
        and (v_subject is null or l.subject_id = v_subject)
        and (v_class = '' or public.student_class(ta.user_id) = v_class)
    ) t on true;

    return jsonb_build_object(
      'period', jsonb_build_object('from', v_from, 'to', v_to, 'days', (v_to - v_from) + 1),
      'filter', jsonb_build_object(
        'class_name', v_class,
        'subject_id', v_subject,
        'subject', (select title from public.subjects where id = v_subject)
      ),
      'generated_at', now(),
      'kpi', jsonb_build_object(
        'students', v_students,
        'teachers', v_teachers,
        'classes', v_classes,
        'lessons_today', v_lessons_today,
        'student_attendance', v_att_pct,
        'student_attendance_total', v_att_total,
        'student_attendance_ok', v_att_ok,
        'teacher_attendance', v_t_att_pct,
        'teacher_attendance_total', v_t_att_total,
        'teacher_attendance_ok', v_t_att_ok,
        'avg_percent', v_avg_percent,
        'gpa', v_gpa,
        'unt_avg', v_unt_avg,
        'unt_max', v_unt_max,
        'unt_attempts', v_unt_attempts
      ),
      'attendance_breakdown', v_breakdown,
      'classes', v_classes_json,
      'subjects', v_subjects,
      'top_students', v_top,
      'at_risk', v_risk,
      'teachers_detail', v_teachers_json,
      'unt', jsonb_build_object(
        'avg', v_unt_avg, 'max', v_unt_max, 'attempts', v_unt_attempts,
        'by_subject', v_unt_by_subject,
        'by_class', v_unt_by_class,
        'recent', v_unt_recent
      ),
      'trend', v_trend
    );
  end;
end $$;

-- ---------------------------------------------------------------------
-- 4. ЕСЕПТЕР
-- ---------------------------------------------------------------------
create or replace function public.school_report_save(
  p_kind text,
  p_format text,
  p_title text,
  p_from date,
  p_to date,
  p_class text default '',
  p_subject uuid default null,
  p_payload jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_subject_title text;
begin
  if not public.analytics_can_manage() then raise exception 'FORBIDDEN'; end if;
  if p_kind not in ('students','teachers','classes','attendance','grades','unt','overview') then
    raise exception 'INVALID_KIND';
  end if;
  if p_format not in ('pdf','excel','csv') then raise exception 'INVALID_FORMAT'; end if;
  if p_to < p_from then raise exception 'INVALID_PERIOD'; end if;

  select title into v_subject_title from public.subjects where id = p_subject;

  insert into public.school_reports(kind, format, title, period_from, period_to, class_name, subject_id, payload, created_by)
  values (p_kind, p_format, left(btrim(coalesce(p_title,'Есеп')), 200), p_from, p_to,
          btrim(coalesce(p_class,'')), p_subject, coalesce(p_payload, '{}'::jsonb), auth.uid())
  returning id into v_id;

  insert into public.analytics_snapshots(kind, period_from, period_to, class_name, subject_id, payload, created_by)
  values (p_kind, p_from, p_to, btrim(coalesce(p_class,'')), p_subject, coalesce(p_payload, '{}'::jsonb), auth.uid());

  perform public._audit_write('report.export', 'school_report', v_id::text,
    jsonb_build_object('kind', p_kind, 'format', p_format, 'from', p_from, 'to', p_to,
                       'class', p_class, 'subject', v_subject_title));

  return v_id;
end $$;

create or replace function public.school_reports_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'kind', r.kind, 'format', r.format, 'title', r.title,
    'period_from', r.period_from, 'period_to', r.period_to,
    'class_name', r.class_name, 'subject_id', r.subject_id,
    'subject', (select title from public.subjects where id = r.subject_id),
    'created_at', r.created_at,
    'author', coalesce((select btrim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')) from public.profiles where id = r.created_by), ''),
    'payload', r.payload
  ) order by r.created_at desc), '[]'::jsonb)
  from public.school_reports r
  where public.analytics_can_manage();
$$;

create or replace function public.audit_logs_list(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'actor_id', a.actor_id, 'actor_name', a.actor_name,
    'action', a.action, 'entity', a.entity, 'entity_id', a.entity_id,
    'meta', a.meta, 'created_at', a.created_at
  ) order by a.created_at desc), '[]'::jsonb)
  from (
    select * from public.audit_logs
    where public.is_director() or public.is_admin()
    order by created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) a;
$$;

-- ---------------------------------------------------------------------
-- 5. GRANTS
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'analytics_can_manage()','school_analytics(date,date,text,uuid)',
    'school_report_save(text,text,text,date,date,text,uuid,jsonb)',
    'school_reports_list()','audit_logs_list(int)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
