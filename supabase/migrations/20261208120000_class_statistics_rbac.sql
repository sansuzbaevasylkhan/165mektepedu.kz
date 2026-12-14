-- Сынып пайыздарының рұқсатын серверде бекіту.
-- Барлық сынып статистикасы мен мектеп жиынтығы тек директорға тиесілі.
drop policy if exists analytics_snapshots_select on public.analytics_snapshots;
create policy analytics_snapshots_select on public.analytics_snapshots
  for select to authenticated using (public.is_director());

drop policy if exists school_reports_select on public.school_reports;
create policy school_reports_select on public.school_reports
  for select to authenticated using (public.is_director());

revoke select on public.analytics_snapshots, public.school_reports from authenticated, anon;

alter function public.school_analytics(date,date,text,uuid) rename to school_analytics_director_internal;
alter function public.school_report_save(text,text,text,date,date,text,uuid,jsonb) rename to school_report_save_director_internal;
alter function public.school_reports_list() rename to school_reports_list_director_internal;
revoke all on function public.school_analytics_director_internal(date,date,text,uuid) from public, anon, authenticated;
revoke all on function public.school_report_save_director_internal(text,text,text,date,date,text,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.school_reports_list_director_internal() from public, anon, authenticated;

create or replace function public.analytics_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_director();
$$;

create or replace function public.school_analytics(
  p_from date default null,
  p_to date default null,
  p_class text default '',
  p_subject uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_director() then
    raise sqlstate '42501' using message = 'FORBIDDEN';
  end if;
  return public.school_analytics_director_internal(p_from, p_to, p_class, p_subject);
end $$;

create or replace function public.school_report_save(
  p_kind text, p_format text, p_title text, p_from date, p_to date,
  p_class text default '', p_subject uuid default null, p_payload jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_director() then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;
  return public.school_report_save_director_internal(
    p_kind, p_format, p_title, p_from, p_to, p_class, p_subject, p_payload);
end $$;

create or replace function public.school_reports_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_director() then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;
  return public.school_reports_list_director_internal();
end $$;

create or replace function public.teacher_class_statistics(
  p_from date default null, p_to date default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_from date := coalesce(p_from, date_trunc('month', current_date)::date);
  v_to date := coalesce(p_to, current_date);
  v_classes jsonb;
begin
  if not public.is_teacher() then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;
  if v_to < v_from or v_to - v_from > 366 then raise exception 'INVALID_PERIOD'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'class_name', c.class_name, 'students', c.student_count,
    'avg_percent', c.avg_percent, 'attendance', c.attendance_percent,
    'students_detail', c.students_detail
  ) order by c.class_name), '[]'::jsonb)
  into v_classes
  from (
    select assigned.class_name,
      count(distinct cm.student_id)::int as student_count,
      (select round(avg(je.score / nullif(je.max_score,0) * 100),1)
         from public.journal_entries je
        where je.class_name = assigned.class_name and je.lesson_date between v_from and v_to) as avg_percent,
      coalesce((select round(
          count(*) filter (where la.status in ('present','late')) * 100.0 / nullif(count(*),0),1)
         from public.lesson_attendance la
        where la.class_name = assigned.class_name and la.lesson_date between v_from and v_to), 0) as attendance_percent,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'student_id', p.id,
          'name', btrim(coalesce(p.last_name,'') || ' ' || coalesce(p.first_name,'')),
          'avg_percent', student_grade.percent,
          'attendance', coalesce(student_attendance.percent, 0)
        ) order by p.last_name, p.first_name)
        from public.class_members cm
        join public.profiles p on p.id = cm.student_id and p.role = 'student' and not p.is_blocked
        left join lateral (
          select round(avg(je.score / nullif(je.max_score,0) * 100),1) as percent
          from public.journal_entries je where je.student_id = p.id and je.class_name = assigned.class_name
            and je.lesson_date between v_from and v_to
        ) student_grade on true
        left join lateral (
          select round(
            count(*) filter (where la.status in ('present','late')) * 100.0 / nullif(count(*),0),1) as percent
          from public.lesson_attendance la where la.student_id = p.id and la.class_name = assigned.class_name
            and la.lesson_date between v_from and v_to
        ) student_attendance on true
        where cm.class_name = assigned.class_name and cm.academic_year_id = public.current_academic_year()
      ), '[]'::jsonb) as students_detail
    from (
      select distinct assigned_class.class_name
      from public.teacher_assignments a
      cross join lateral unnest(a.classes) as assigned_class(class_name)
      where a.teacher_id = auth.uid()
        and (a.academic_year_id is null or a.academic_year_id = public.current_academic_year())
    ) assigned
    left join public.class_members cm
      on cm.class_name = assigned.class_name and cm.academic_year_id = public.current_academic_year()
    group by assigned.class_name
  ) c;

  return jsonb_build_object('period', jsonb_build_object('from', v_from, 'to', v_to), 'classes', v_classes);
end $$;

revoke all on function public.school_analytics(date,date,text,uuid) from public, anon;
revoke all on function public.school_report_save(text,text,text,date,date,text,uuid,jsonb) from public, anon;
revoke all on function public.school_reports_list() from public, anon;
revoke all on function public.teacher_class_statistics(date,date) from public, anon;
grant execute on function public.school_analytics(date,date,text,uuid) to authenticated;
grant execute on function public.school_report_save(text,text,text,date,date,text,uuid,jsonb) to authenticated;
grant execute on function public.school_reports_list() to authenticated;
grant execute on function public.teacher_class_statistics(date,date) to authenticated;

notify pgrst, 'reload schema';

