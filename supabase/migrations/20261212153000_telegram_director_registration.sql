-- Telegram контакті арқылы директорды растау. Ешбір Auth metadata өзі рөл тағайындай алмайды.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.director_telegram_registrations (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^\+7[0-9]{10}$'),
  first_name text not null check (char_length(btrim(first_name)) between 1 and 60),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 60),
  ticket_hash text not null unique check (ticket_hash ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending'
    check (status in ('pending','waiting_contact','verified','claimed','expired')),
  telegram_user_id bigint,
  telegram_chat_id bigint,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  verified_at timestamptz,
  claimed_at timestamptz,
  claimed_user_id uuid unique references auth.users(id) on delete set null
);

create index if not exists director_telegram_registrations_phone_idx
  on public.director_telegram_registrations(phone, created_at desc);
create index if not exists director_telegram_registrations_telegram_idx
  on public.director_telegram_registrations(telegram_user_id, created_at desc)
  where status = 'waiting_contact';
create unique index if not exists director_telegram_one_active_challenge_idx
  on public.director_telegram_registrations(phone)
  where status in ('pending','waiting_contact','verified');

alter table public.director_telegram_registrations enable row level security;
revoke all on public.director_telegram_registrations from public, anon, authenticated;
grant all on public.director_telegram_registrations to service_role;

-- Тіркеу триггері Telegram-да расталған бір реттік билетті тексеріп, директор рөлін атомарлы береді.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_requested_role text := m->>'role';
  v_role text;
  v_phone text := coalesce(m->>'phone', new.phone);
  v_first text := btrim(coalesce(m->>'first_name',''));
  v_last text := btrim(coalesce(m->>'last_name',''));
  v_ticket text := m->>'telegram_registration_ticket';
  v_ticket_hash text;
  v_registration public.director_telegram_registrations%rowtype;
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
    if v_ticket is null or v_ticket !~ '^[a-f0-9]{64}$' then
      raise exception 'DIRECTOR_TELEGRAM_NOT_VERIFIED';
    end if;
    v_ticket_hash := encode(digest(convert_to(v_ticket, 'UTF8'), 'sha256'), 'hex');

    select * into v_registration
      from public.director_telegram_registrations
     where ticket_hash = v_ticket_hash and phone = v_phone
       and lower(first_name) = lower(v_first) and lower(last_name) = lower(v_last)
       and status = 'verified' and expires_at > now()
     for update;
    if not found then raise exception 'DIRECTOR_TELEGRAM_NOT_VERIFIED'; end if;

    perform 1 from public.director_signup_allowlist
     where phone = v_phone and claimed_user_id is null
     for update;
    if not found then raise exception 'DIRECTOR_NOT_APPROVED'; end if;

    update public.director_signup_allowlist
       set claimed_at = now(), claimed_user_id = new.id
     where phone = v_phone and claimed_user_id is null;
    if not found then raise exception 'DIRECTOR_NOT_APPROVED'; end if;

    update public.director_telegram_registrations
       set status = 'claimed', claimed_at = now(), claimed_user_id = new.id
     where id = v_registration.id and status = 'verified';
    if not found then raise exception 'DIRECTOR_TELEGRAM_NOT_VERIFIED'; end if;
    v_role := 'director';
  end if;

  insert into public.profiles(id, role, first_name, last_name, phone)
  values (new.id, v_role, v_first, v_last, v_phone);

  if v_role = 'teacher' then
    insert into public.teacher_profiles(user_id) values (new.id);
  end if;
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- SMS арқылы берілетін бұрынғы RPC-ті жауып, Telegram тексеруін міндетті етеді.
create or replace function public.director_claim_signup() returns void
language plpgsql security definer set search_path = public as $$
begin
  raise sqlstate '42501' using message = 'DIRECTOR_TELEGRAM_REQUIRED';
end $$;
revoke all on function public.director_claim_signup() from public, anon, authenticated;
notify pgrst, 'reload schema';
