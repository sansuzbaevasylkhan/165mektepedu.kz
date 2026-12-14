-- =====================================================================
-- 165 MEKTEP — EMERGENCY ALERTS (шұғыл хабарландыру жүйесі)
-- Additive migration: бар кестелерге тимейді.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. AUDIT LOGS (барлық модуль үшін ортақ өзгеріс журналы)
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id bigserial primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default '',
  action text not null check (char_length(action) between 2 and 80),
  entity text not null check (char_length(entity) between 2 and 60),
  entity_id text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);
create index if not exists audit_logs_entity_idx on public.audit_logs(entity, entity_id);
create index if not exists audit_logs_actor_idx on public.audit_logs(actor_id, created_at desc);

alter table public.audit_logs enable row level security;
drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated using (public.is_director() or public.is_admin());
revoke insert, update, delete on public.audit_logs from authenticated, anon;
revoke all on public.audit_logs from anon;
grant select on public.audit_logs to authenticated;

create or replace function public._audit_write(p_action text, p_entity text, p_entity_id text, p_meta jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs(actor_id, actor_name, action, entity, entity_id, meta)
  select auth.uid(),
         coalesce((select btrim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')) from public.profiles where id = auth.uid()), 'system'),
         p_action, p_entity, coalesce(p_entity_id,''), coalesce(p_meta,'{}'::jsonb);
$$;
revoke execute on function public._audit_write(text,text,text,jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. РҰҚСАТ КӨМЕКШІЛЕРІ
-- ---------------------------------------------------------------------
-- Директор — толық құқық. Әкімші — директор берген 'edit' рұқсаты болса.
create or replace function public.alert_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_director() or (public.is_admin() and public.teacher_admin_has('edit'));
$$;

-- CRITICAL деңгейін тек директор немесе 'accounts' рұқсаты бар әкімші жариялай алады.
create or replace function public.alert_can_critical() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_director() or (public.is_admin() and public.teacher_admin_has('accounts'));
$$;

-- ---------------------------------------------------------------------
-- 3. КЕСТЕЛЕР
-- ---------------------------------------------------------------------
create table if not exists public.emergency_alerts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 160),
  body text not null check (char_length(body) between 3 and 4000),
  category text not null default 'general'
    check (category in ('emergency','warning','announcement','weather','closure','schedule','general')),
  priority text not null default 'low'
    check (priority in ('low','medium','critical')),
  audience text not null default 'all'
    check (audience in ('all','teachers','students','parents','class','users')),
  class_name text not null default '' check (char_length(class_name) <= 20),
  status text not null default 'draft'
    check (status in ('draft','scheduled','published','closed')),
  publish_at timestamptz not null default now(),
  published_at timestamptz,
  expires_at timestamptz,
  closed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (audience <> 'class' or char_length(btrim(class_name)) > 0),
  check (expires_at is null or expires_at > publish_at)
);
create index if not exists emergency_alerts_status_idx
  on public.emergency_alerts(status, priority, publish_at desc);
create index if not exists emergency_alerts_created_idx
  on public.emergency_alerts(created_at desc);

create table if not exists public.emergency_alert_recipients (
  alert_id uuid not null references public.emergency_alerts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null default 'audience' check (source in ('audience','selected')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);
create index if not exists emergency_recipients_user_idx
  on public.emergency_alert_recipients(user_id, created_at desc);

create table if not exists public.emergency_alert_acknowledgements (
  alert_id uuid not null references public.emergency_alerts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'read' check (kind in ('read','ack')),
  ack_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);
create index if not exists emergency_acks_alert_idx
  on public.emergency_alert_acknowledgements(alert_id, kind);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null default '',
  auth text not null default '',
  user_agent text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);

drop trigger if exists emergency_alerts_updated on public.emergency_alerts;
create trigger emergency_alerts_updated before update on public.emergency_alerts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 4. АУДИТ ТРИГГЕРІ
-- ---------------------------------------------------------------------
create or replace function public._alert_audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs(actor_id, actor_name, action, entity, entity_id, meta)
  values (
    auth.uid(),
    coalesce((select btrim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')) from public.profiles where id = auth.uid()), 'system'),
    case tg_op when 'INSERT' then 'alert.create' when 'DELETE' then 'alert.delete' else 'alert.update' end,
    'emergency_alert',
    coalesce(new.id, old.id)::text,
    jsonb_build_object(
      'title', coalesce(new.title, old.title),
      'status', coalesce(new.status, old.status),
      'priority', coalesce(new.priority, old.priority),
      'audience', coalesce(new.audience, old.audience)
    )
  );
  return coalesce(new, old);
end $$;

drop trigger if exists emergency_alerts_audit on public.emergency_alerts;
create trigger emergency_alerts_audit
  after insert or update or delete on public.emergency_alerts
  for each row execute function public._alert_audit_trigger();

-- ---------------------------------------------------------------------
-- 5. АУДИТОРИЯНЫ АНЫҚТАУ
-- ---------------------------------------------------------------------
create or replace function public._alert_matches(p_audience text, p_class text, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.profiles where id = p_user and role in ('director','admin') and not is_blocked) then true
    else case p_audience
      when 'all' then exists (select 1 from public.profiles where id = p_user and not is_blocked)
      when 'teachers' then exists (select 1 from public.profiles where id = p_user and role = 'teacher' and not is_blocked)
      when 'students' then exists (select 1 from public.profiles where id = p_user and role = 'student' and not is_blocked)
      when 'parents' then exists (select 1 from public.profiles where id = p_user and role = 'parent' and not is_blocked)
      when 'class' then
        exists (select 1 from public.profiles p
                where p.id = p_user and p.role = 'student' and not p.is_blocked
                  and exists (select 1 from public.class_members cm
                              where cm.student_id = p_user and cm.class_name = p_class))
        or exists (select 1 from public.profiles p
                where p.id = p_user and p.role = 'parent' and not p.is_blocked
                  and exists (select 1 from public.parent_student_links l
                              join public.class_members cm on cm.student_id = l.student_id
                              where l.parent_id = p_user and l.status = 'approved' and cm.class_name = p_class))
        or exists (select 1 from public.teacher_assignments t
                   where t.teacher_id = p_user and p_class = any(t.classes))
      when 'users' then false
      else false
    end
  end;
$$;
revoke execute on function public._alert_matches(text,text,uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. ЖЕТКІЗУ (recipients + notifications)
-- ---------------------------------------------------------------------
create or replace function public._alert_resolve(p_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_added int := 0;
begin
  insert into public.emergency_alert_recipients(alert_id, user_id, source)
  select a.id, p.id, 'audience'
  from public.emergency_alerts a
  join public.profiles p on p.id <> a.created_by
  where a.id = p_id
    and a.audience <> 'users'
    and public._alert_matches(a.audience, a.class_name, p.id)
  on conflict (alert_id, user_id) do nothing;
  get diagnostics v_added = row_count;

  insert into public.notifications(user_id, title, body, kind, link)
  select r.user_id, a.title, left(a.body, 500), 'system', '/alerts'
  from public.emergency_alert_recipients r
  join public.emergency_alerts a on a.id = r.alert_id
  where r.alert_id = p_id and r.notified_at is null;

  update public.emergency_alert_recipients set notified_at = now()
  where alert_id = p_id and notified_at is null;

  return v_added;
end $$;
revoke execute on function public._alert_resolve(uuid) from public, anon, authenticated;

create or replace function public.alert_dispatch_due() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_count int := 0;
begin
  for r in
    update public.emergency_alerts
      set status = 'published', published_at = coalesce(published_at, publish_at)
      where status = 'scheduled' and publish_at <= now()
      returning id
  loop
    perform public._alert_resolve(r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------
-- 7. RPC — БАСҚАРУ
-- ---------------------------------------------------------------------
create or replace function public.alert_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p_payload->>'id','')::uuid;
  v_title text := btrim(coalesce(p_payload->>'title',''));
  v_body text := btrim(coalesce(p_payload->>'body',''));
  v_category text := coalesce(nullif(p_payload->>'category',''), 'general');
  v_priority text := coalesce(nullif(p_payload->>'priority',''), 'low');
  v_audience text := coalesce(nullif(p_payload->>'audience',''), 'all');
  v_class text := btrim(coalesce(p_payload->>'class_name',''));
  v_publish timestamptz := coalesce(nullif(p_payload->>'publish_at','')::timestamptz, now());
  v_expires timestamptz := nullif(p_payload->>'expires_at','')::timestamptz;
  v_status text;
begin
  if not public.alert_can_manage() then raise exception 'FORBIDDEN'; end if;
  if char_length(v_title) < 3 or char_length(v_title) > 160 then raise exception 'INVALID_TITLE'; end if;
  if char_length(v_body) < 3 or char_length(v_body) > 4000 then raise exception 'INVALID_BODY'; end if;
  if v_category not in ('emergency','warning','announcement','weather','closure','schedule','general') then
    raise exception 'INVALID_CATEGORY';
  end if;
  if v_priority not in ('low','medium','critical') then raise exception 'INVALID_PRIORITY'; end if;
  if v_audience not in ('all','teachers','students','parents','class','users') then
    raise exception 'INVALID_AUDIENCE';
  end if;
  if v_priority = 'critical' and not public.alert_can_critical() then
    raise exception 'CRITICAL_FORBIDDEN';
  end if;
  if v_audience = 'class' and v_class = '' then raise exception 'CLASS_REQUIRED'; end if;
  if v_expires is not null and v_expires <= v_publish then raise exception 'INVALID_EXPIRES'; end if;

  if v_id is null then
    insert into public.emergency_alerts(
      title, body, category, priority, audience, class_name,
      publish_at, expires_at, created_by, updated_by)
    values (v_title, v_body, v_category, v_priority, v_audience, v_class,
      v_publish, v_expires, auth.uid(), auth.uid())
    returning id, status into v_id, v_status;
  else
    update public.emergency_alerts
      set title = v_title, body = v_body, category = v_category, priority = v_priority,
          audience = v_audience, class_name = v_class, publish_at = v_publish,
          expires_at = v_expires, updated_by = auth.uid()
      where id = v_id
      returning status into v_status;
    if v_status is null then raise exception 'NOT_FOUND'; end if;
  end if;

  delete from public.emergency_alert_recipients
    where alert_id = v_id and source = 'selected';

  if v_audience = 'users' then
    insert into public.emergency_alert_recipients(alert_id, user_id, source)
    select v_id, p.id, 'selected'
    from public.profiles p
    where p.id::text in (
      select jsonb_array_elements_text(coalesce(p_payload->'user_ids','[]'::jsonb))
    )
    on conflict (alert_id, user_id) do nothing;
    if not exists (select 1 from public.emergency_alert_recipients where alert_id = v_id) then
      raise exception 'USERS_REQUIRED';
    end if;
  end if;

  return (select to_jsonb(a) from public.emergency_alerts a where a.id = v_id);
end $$;

create or replace function public.alert_publish(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_a public.emergency_alerts; v_new_status text;
begin
  if not public.alert_can_manage() then raise exception 'FORBIDDEN'; end if;
  select * into v_a from public.emergency_alerts where id = p_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_a.status not in ('draft','scheduled') then raise exception 'ALREADY_PUBLISHED'; end if;

  if exists (
    select 1 from public.emergency_alerts
    where id <> p_id and status = 'published'
      and lower(title) = lower(v_a.title)
      and coalesce(published_at, publish_at) > now() - interval '30 minutes'
  ) then
    raise exception 'DUPLICATE_ALERT';
  end if;

  if v_a.publish_at > now() then
    update public.emergency_alerts set status = 'scheduled' where id = p_id;
    v_new_status := 'scheduled';
  else
    update public.emergency_alerts
      set status = 'published', published_at = now()
      where id = p_id;
    perform public._alert_resolve(p_id);
    v_new_status := 'published';
  end if;

  perform public._audit_write('alert.publish', 'emergency_alert', p_id::text,
    jsonb_build_object('title', v_a.title, 'priority', v_a.priority, 'status', v_new_status));
  return jsonb_build_object('id', p_id, 'status', v_new_status);
end $$;

create or replace function public.alert_close(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_title text;
begin
  if not public.alert_can_manage() then raise exception 'FORBIDDEN'; end if;
  update public.emergency_alerts
    set status = 'closed', closed_at = now(), updated_by = auth.uid()
    where id = p_id and status in ('draft','scheduled','published')
    returning title into v_title;
  if v_title is null then raise exception 'NOT_FOUND'; end if;
  perform public._audit_write('alert.close', 'emergency_alert', p_id::text, jsonb_build_object('title', v_title));
end $$;

create or replace function public.alert_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_status text; v_title text;
begin
  if not public.alert_can_manage() then raise exception 'FORBIDDEN'; end if;
  select status, title into v_status, v_title from public.emergency_alerts where id = p_id;
  if v_status is null then raise exception 'NOT_FOUND'; end if;
  if v_status in ('published','scheduled') then raise exception 'CLOSE_FIRST'; end if;
  delete from public.emergency_alerts where id = p_id;
  perform public._audit_write('alert.delete', 'emergency_alert', p_id::text, jsonb_build_object('title', v_title));
end $$;

-- ---------------------------------------------------------------------
-- 8. RPC — ПАЙДАЛАНУШЫ
-- ---------------------------------------------------------------------
create or replace function public.alert_my() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_result jsonb;
begin
  if v_uid is null or not public.is_active() then raise exception 'FORBIDDEN'; end if;
  perform public.alert_dispatch_due();

  -- Кейін тіркелген пайдаланушыға да жеткізу
  insert into public.emergency_alert_recipients(alert_id, user_id, source)
  select a.id, v_uid, 'audience'
  from public.emergency_alerts a
  where a.status = 'published'
    and (a.expires_at is null or a.expires_at > now())
    and a.audience <> 'users'
    and public._alert_matches(a.audience, a.class_name, v_uid)
    and not exists (
      select 1 from public.emergency_alert_recipients r
      where r.alert_id = a.id and r.user_id = v_uid
    )
  on conflict (alert_id, user_id) do nothing;

  insert into public.notifications(user_id, title, body, kind, link)
  select v_uid, a.title, left(a.body, 500), 'system', '/alerts'
  from public.emergency_alert_recipients r
  join public.emergency_alerts a on a.id = r.alert_id
  where r.user_id = v_uid and r.notified_at is null
    and a.status = 'published'
    and (a.expires_at is null or a.expires_at > now());

  update public.emergency_alert_recipients r
    set notified_at = now()
    where r.user_id = v_uid and r.notified_at is null
      and exists (select 1 from public.emergency_alerts a where a.id = r.alert_id and a.status = 'published');

  select coalesce(jsonb_agg(row order by
      case row->>'priority' when 'critical' then 0 when 'medium' then 1 else 2 end,
      (row->>'published_at')::timestamptz desc), '[]'::jsonb)
  into v_result
  from (
    select jsonb_build_object(
      'id', a.id,
      'title', a.title,
      'body', a.body,
      'category', a.category,
      'priority', a.priority,
      'audience', a.audience,
      'class_name', a.class_name,
      'status', a.status,
      'publish_at', a.publish_at,
      'published_at', coalesce(a.published_at, a.publish_at),
      'expires_at', a.expires_at,
      'author', coalesce((select btrim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')) from public.profiles where id = a.created_by), ''),
      'ack', (ac.alert_id is not null),
      'ack_kind', ac.kind,
      'acked_at', ac.ack_at
    ) as row
    from public.emergency_alerts a
    join public.emergency_alert_recipients r on r.alert_id = a.id and r.user_id = v_uid
    left join public.emergency_alert_acknowledgements ac on ac.alert_id = a.id and ac.user_id = v_uid
    where a.status = 'published'
      and (a.expires_at is null or a.expires_at > now())
  ) s;

  return v_result;
end $$;

create or replace function public.alert_ack(p_id uuid, p_kind text default 'ack') returns void
language plpgsql security definer set search_path = public as $$
declare v_kind text := case when p_kind = 'ack' then 'ack' else 'read' end;
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.emergency_alerts where id = p_id and status in ('published','closed')) then
    raise exception 'NOT_FOUND';
  end if;
  if not exists (select 1 from public.emergency_alert_recipients where alert_id = p_id and user_id = auth.uid()) then
    raise exception 'NOT_A_RECIPIENT';
  end if;
  insert into public.emergency_alert_acknowledgements(alert_id, user_id, kind, ack_at)
  values (p_id, auth.uid(), v_kind, now())
  on conflict (alert_id, user_id) do update
    set kind = case when excluded.kind = 'ack' then 'ack' else public.emergency_alert_acknowledgements.kind end,
        ack_at = now();
end $$;

-- ---------------------------------------------------------------------
-- 9. RPC — ДИРЕКТОР ЕСЕПТЕРІ
-- ---------------------------------------------------------------------
create or replace function public.alert_manage_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'body', a.body, 'category', a.category,
    'priority', a.priority, 'audience', a.audience, 'class_name', a.class_name,
    'status', a.status, 'publish_at', a.publish_at, 'published_at', a.published_at,
    'expires_at', a.expires_at, 'closed_at', a.closed_at,
    'created_at', a.created_at, 'updated_at', a.updated_at,
    'author', coalesce((select btrim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')) from public.profiles where id = a.created_by), ''),
    'recipients', (select count(*) from public.emergency_alert_recipients r where r.alert_id = a.id),
    'acked', (select count(*) from public.emergency_alert_acknowledgements k where k.alert_id = a.id and k.kind = 'ack'),
    'read', (select count(*) from public.emergency_alert_acknowledgements k where k.alert_id = a.id)
  ) order by a.created_at desc), '[]'::jsonb)
  from public.emergency_alerts a
  where public.alert_can_manage();
$$;

create or replace function public.alert_ack_report(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_alert jsonb; v_users jsonb; v_classes jsonb;
begin
  if not public.alert_can_manage() then raise exception 'FORBIDDEN'; end if;

  select to_jsonb(a) into v_alert from public.emergency_alerts a where a.id = p_id;
  if v_alert is null then raise exception 'NOT_FOUND'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', p.id,
    'name', btrim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')),
    'role', p.role,
    'class_name', coalesce(public.student_class(p.id), ''),
    'acked', (ac.kind = 'ack'),
    'read', (ac.alert_id is not null),
    'acked_at', ac.ack_at
  ) order by (ac.kind = 'ack') asc, p.last_name, p.first_name), '[]'::jsonb)
  into v_users
  from public.emergency_alert_recipients r
  join public.profiles p on p.id = r.user_id
  left join public.emergency_alert_acknowledgements ac on ac.alert_id = r.alert_id and ac.user_id = r.user_id
  where r.alert_id = p_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'class_name', s.cls, 'total', s.total, 'acked', s.acked
  ) order by s.cls), '[]'::jsonb)
  into v_classes
  from (
    select coalesce(nullif(public.student_class(r.user_id), ''), 'Ата-ана') as cls,
           count(*) as total,
           count(ac.alert_id) filter (where ac.kind = 'ack') as acked
    from public.emergency_alert_recipients r
    left join public.emergency_alert_acknowledgements ac on ac.alert_id = r.alert_id and ac.user_id = r.user_id
    where r.alert_id = p_id
    group by 1
  ) s;

  return jsonb_build_object('alert', v_alert, 'users', v_users, 'classes', v_classes);
end $$;

-- ---------------------------------------------------------------------
-- 10. RPC — BROWSER PUSH SUBSCRIPTIONS
-- ---------------------------------------------------------------------
-- ---------------------------------------------------------------------
-- 10. RPC — ПАЙДАЛАНУШЫ ТІЗІМІ ЖӘНЕ BROWSER PUSH
-- ---------------------------------------------------------------------
create or replace function public.alert_user_directory(p_role text default '', p_search text default '')
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.alert_can_manage() then coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'name', x.name, 'role', x.role, 'class_name', x.class_name, 'phone', x.phone
  ) order by x.name), '[]'::jsonb) else '[]'::jsonb end
  from (
    select p.id,
           btrim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')) as name,
           p.role,
           coalesce(public.student_class(p.id), '') as class_name,
           p.phone
    from public.profiles p
    where not p.is_blocked
      and (coalesce(p_role,'') = '' or p.role = p_role)
      and (coalesce(p_search,'') = ''
           or p.first_name ilike '%' || p_search || '%'
           or p.last_name ilike '%' || p_search || '%'
           or p.phone like '%' || p_search || '%')
    order by p.last_name, p.first_name
    limit 200
  ) x;
$$;

create or replace function public.push_save(p_endpoint text, p_p256dh text default '', p_auth text default '', p_ua text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active() then raise exception 'FORBIDDEN'; end if;
  if char_length(coalesce(p_endpoint,'')) < 10 then raise exception 'INVALID_ENDPOINT'; end if;
  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, coalesce(p_p256dh,''), coalesce(p_auth,''), left(coalesce(p_ua,''), 300))
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

create or replace function public.push_remove(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- 11. RLS
-- ---------------------------------------------------------------------
alter table public.emergency_alerts enable row level security;
alter table public.emergency_alert_recipients enable row level security;
alter table public.emergency_alert_acknowledgements enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists emergency_alerts_select on public.emergency_alerts;
create policy emergency_alerts_select on public.emergency_alerts
  for select to authenticated using (
    public.alert_can_manage()
    or exists (
      select 1 from public.emergency_alert_recipients r
      where r.alert_id = id and r.user_id = auth.uid()
    )
  );

drop policy if exists emergency_recipients_select on public.emergency_alert_recipients;
create policy emergency_recipients_select on public.emergency_alert_recipients
  for select to authenticated using (user_id = auth.uid() or public.alert_can_manage());

drop policy if exists emergency_acks_select on public.emergency_alert_acknowledgements;
create policy emergency_acks_select on public.emergency_alert_acknowledgements
  for select to authenticated using (user_id = auth.uid() or public.alert_can_manage());

drop policy if exists push_subscriptions_select on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

revoke insert, update, delete on public.emergency_alerts from authenticated, anon;
revoke insert, update, delete on public.emergency_alert_recipients from authenticated, anon;
revoke insert, update, delete on public.emergency_alert_acknowledgements from authenticated, anon;
revoke insert, update, delete on public.push_subscriptions from authenticated, anon;
revoke all on public.emergency_alerts from anon;
revoke all on public.emergency_alert_recipients from anon;
revoke all on public.emergency_alert_acknowledgements from anon;
revoke all on public.push_subscriptions from anon;
grant select on public.emergency_alerts to authenticated;
grant select on public.emergency_alert_recipients to authenticated;
grant select on public.emergency_alert_acknowledgements to authenticated;
grant select on public.push_subscriptions to authenticated;

-- ---------------------------------------------------------------------
-- 12. GRANTS + REALTIME
-- ---------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'alert_can_manage()','alert_can_critical()','alert_dispatch_due()','alert_save(jsonb)',
    'alert_publish(uuid)','alert_close(uuid)','alert_delete(uuid)','alert_my()',
    'alert_ack(uuid,text)','alert_manage_list()','alert_ack_report(uuid)',
    'alert_user_directory(text,text)',
    'push_save(text,text,text,text)','push_remove(text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'emergency_alerts') then
      alter publication supabase_realtime add table public.emergency_alerts;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'emergency_alert_recipients') then
      alter publication supabase_realtime add table public.emergency_alert_recipients;
    end if;
  end if;
end $$;
