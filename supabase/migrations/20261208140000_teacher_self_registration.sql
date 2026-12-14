-- Мұғалімнің телефон нөмірі мен құпиясөз арқылы өздігінен тіркелуі.
-- Supabase Auth құпиясөзді қауіпсіз хэшпен сақтайды.

-- Бір телефон нөмірі тек бір профильге тиесілі болсын.
create unique index if not exists profiles_phone_uidx on public.profiles(phone);

-- Каттоо metadata'сынан teacher гана кабыл алынат; admin/director маани болсо student кылып түшүрүлөт.
-- Мугалим профили ошол эле транзакцияда түзүлөт, директордун тизмесине дароо чыгат.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role text;
  v_phone text := m->>'phone';
  v_first text := btrim(coalesce(m->>'first_name',''));
  v_last text := btrim(coalesce(m->>'last_name',''));
begin
  v_role := case
    when m->>'role' = 'parent' then 'parent'
    when m->>'role' = 'teacher' then 'teacher'
    else 'student'
  end;

  if v_phone is null or v_phone !~ '^\+7[0-9]{10}$' then
    raise exception 'INVALID_PHONE';
  end if;
  if char_length(v_first) not between 1 and 60 or char_length(v_last) not between 1 and 60 then
    raise exception 'INVALID_NAME';
  end if;

  insert into public.profiles(id, role, first_name, last_name, phone)
  values (new.id, v_role, v_first, v_last, v_phone);

  if v_role = 'teacher' then
    insert into public.teacher_profiles(user_id) values (new.id);
  end if;

  return new;
end $$;

-- Бұл функцияны Auth триггері ғана шақыра алады.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

notify pgrst, 'reload schema';
