-- Сабаққа кешіккен немесе келмеген оқушыға және оның ата-анасына хабарлау.
create or replace function public.notify_attendance_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_name text;
  v_subject_title text;
  v_status_label text;
  v_body text;
begin
  if tg_op = 'UPDATE' and old.status = new.status then
    return new;
  end if;

  if new.status not in ('late', 'absent') then
    return new;
  end if;

  select concat_ws(' ', p.last_name, p.first_name)
    into v_student_name
    from public.profiles p where p.id = new.student_id;
  select s.title into v_subject_title
    from public.subjects s where s.id = new.subject_id;

  v_status_label := case new.status
    when 'late' then 'сабаққа кешікті'
    else 'сабаққа келмеді'
  end;
  v_body := format('%s сыныбы · %s пәні · %s. Күні: %s.',
    new.class_name, coalesce(v_subject_title, 'Пән'), v_status_label,
    to_char(new.lesson_date, 'DD.MM.YYYY'));
  insert into public.notifications(user_id, title, body, kind, link)
  select p.id,
         case new.status when 'late' then 'Оқушы сабаққа кешікті' else 'Оқушы сабаққа келмеді' end,
         v_body, 'system', '/cabinet'
    from public.profiles p
   where p.id = new.student_id and p.role = 'student' and not p.is_blocked;

  insert into public.notifications(user_id, title, body, kind, link)
  select distinct p.id,
         case new.status when 'late' then 'Балаңыз сабаққа кешікті' else 'Балаңыз сабаққа келмеді' end,
         format('%s: %s', coalesce(v_student_name, 'Оқушы'), v_body),
         'system', '/cabinet'
    from public.parent_student_links l
    join public.profiles p on p.id = l.parent_id
   where l.student_id = new.student_id and l.status = 'approved'
     and p.role = 'parent' and not p.is_blocked;

  return new;
end;
$$;

drop trigger if exists lesson_attendance_notify on public.lesson_attendance;
create trigger lesson_attendance_notify
  after insert or update of status on public.lesson_attendance
  for each row execute function public.notify_attendance_change();

revoke all on function public.notify_attendance_change() from public, anon, authenticated;
