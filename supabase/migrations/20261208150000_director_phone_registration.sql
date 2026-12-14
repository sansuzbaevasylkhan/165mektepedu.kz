-- SMS-растаудан кийин гана алдын ала бекитилген номерге director укугун берүү.
-- Supabase Auth phone provider / SMS gateway өзүнчө бапталышы керек.

create table if not exists public.director_signup_allowlist (
  phone text primary key check (phone ~ '^\+7[0-9]{10}$'),
  approved_at timestamptz not null default now(),
  claimed_at timestamptz,
  claimed_user_id uuid unique references auth.users(id) on delete set null
);

alter table public.director_signup_allowlist enable row level security;
revoke all on public.director_signup_allowlist from public, anon, authenticated;

-- Директорге телефонду талап кылат, бирок SMS ырасталганга чейин student ролун гана берет.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_requested_role text := m->>'role';
  v_role text;
  v_phone text := coalesce(m->>'phone', new.phone);
  v_first text := btrim(coalesce(m->>'first_name',''));
  v_last text := btrim(coalesce(m->>'last_name',''));
begin
  v_role := case
    when v_requested_role = 'parent' then 'parent'
    when v_requested_role = 'teacher' then 'teacher'
    else 'student'
  end;

  if v_phone is null or v_phone !~ '^\+7[0-9]{10}$' then raise exception 'INVALID_PHONE'; end if;
  if char_length(v_first) not between 1 and 60 or char_length(v_last) not between 1 and 60 then
    raise exception 'INVALID_NAME';
  end if;

  if v_requested_role = 'director' then
    perform 1 from public.director_signup_allowlist
      where phone = v_phone and claimed_user_id is null;
    if not found then raise exception 'DIRECTOR_NOT_APPROVED'; end if;
    v_role := 'student';
  end if;

  insert into public.profiles(id, role, first_name, last_name, phone)
  values (new.id, v_role, v_first, v_last, v_phone);

  if v_role = 'teacher' then
    insert into public.teacher_profiles(user_id) values (new.id);
  end if;
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Бул RPC тастыкталган Auth телефон сессиясынан гана чакырылат.
create or replace function public.director_claim_signup() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user auth.users;
  v_phone text;
begin
  if auth.uid() is null then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;

  select * into v_user from auth.users
   where id = auth.uid() and phone_confirmed_at is not null
   for update;
  if not found then raise exception 'DIRECTOR_PHONE_NOT_VERIFIED'; end if;
  if v_user.raw_user_meta_data->>'role' is distinct from 'director' then
    raise sqlstate '42501' using message = 'FORBIDDEN';
  end if;

  v_phone := coalesce(v_user.phone, v_user.raw_user_meta_data->>'phone');
  if v_phone is null or v_phone !~ '^\+7[0-9]{10}$' then raise exception 'INVALID_PHONE'; end if;

  if exists (select 1 from public.profiles where id = auth.uid() and role = 'director' and phone = v_phone)
     and exists (select 1 from public.director_signup_allowlist where phone = v_phone and claimed_user_id = auth.uid()) then
    return;
  end if;

  perform 1 from public.director_signup_allowlist
   where phone = v_phone and claimed_user_id is null
   for update;
  if not found then raise exception 'DIRECTOR_NOT_APPROVED'; end if;

  update public.profiles set role = 'director'
   where id = auth.uid() and role = 'student' and phone = v_phone;
  if not found then raise exception 'DIRECTOR_PROFILE_NOT_FOUND'; end if;

  update public.director_signup_allowlist
     set claimed_at = now(), claimed_user_id = auth.uid()
   where phone = v_phone and claimed_user_id is null;
  if not found then raise exception 'DIRECTOR_NOT_APPROVED'; end if;
end $$;

revoke all on function public.director_claim_signup() from public, anon;
grant execute on function public.director_claim_signup() to authenticated;

notify pgrst, 'reload schema';

-- PostgreSQL administrator approves each number before registration:
-- insert into public.director_signup_allowlist(phone) values ('+7XXXXXXXXXX');
