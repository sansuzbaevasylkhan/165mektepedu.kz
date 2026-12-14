-- Мұғалімнің ата-ана/оқушы хабарламаларына жауап беруін бақылау.
alter table public.teacher_messages
  add column if not exists delivered_at timestamptz not null default now(),
  add column if not exists replied_at timestamptz,
  add column if not exists reply_to_id uuid references public.teacher_messages(id) on delete set null,
  add column if not exists reply_message_id uuid references public.teacher_messages(id) on delete set null;
update public.teacher_messages set delivered_at = created_at;
create index if not exists teacher_messages_monitor_idx
  on public.teacher_messages(recipient_id, class_name, delivered_at desc) where reply_to_id is null;

create table if not exists public.teacher_message_monitor_settings (
  singleton boolean primary key default true check (singleton),
  response_deadline_hours int not null default 24 check (response_deadline_hours between 1 and 168),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.teacher_message_monitor_settings(singleton, response_deadline_hours)
values (true, 24) on conflict (singleton) do nothing;
alter table public.teacher_message_monitor_settings enable row level security;
revoke all on public.teacher_message_monitor_settings from anon, authenticated;

create table if not exists public.teacher_message_reminders (
  message_id uuid not null references public.teacher_messages(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  recipient_kind text not null check (recipient_kind in ('teacher','director')),
  created_at timestamptz not null default now(),
  primary key (message_id, recipient_id, recipient_kind)
);
alter table public.teacher_message_reminders enable row level security;
revoke all on public.teacher_message_reminders from anon, authenticated;

create or replace function public.teacher_message_reply(p_message uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_msg public.teacher_messages%rowtype; v_reply uuid; v_body text := btrim(coalesce(p_body,''));
begin
  if not public.is_teacher() then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;
  if char_length(v_body) not between 1 and 5000 then raise exception 'INVALID_BODY'; end if;
  select * into v_msg from public.teacher_messages where id = p_message for update;
  if not found or v_msg.recipient_id <> auth.uid() or v_msg.sender_id = auth.uid()
     or v_msg.reply_to_id is not null or v_msg.class_name = ''
     or not public.teacher_has_class(v_msg.class_name)
     or not exists (select 1 from public.profiles where id = v_msg.sender_id
       and role in ('parent','student') and not is_blocked) then
    raise sqlstate '42501' using message = 'FORBIDDEN';
  end if;
  insert into public.teacher_messages(sender_id, recipient_id, audience, class_name, subject_id,
    student_id, title, body, important, reply_to_id)
  values (auth.uid(), v_msg.sender_id, 'individual', v_msg.class_name, v_msg.subject_id,
    v_msg.student_id, left('Re: ' || v_msg.title, 200), v_body, v_msg.important, v_msg.id)
  returning id into v_reply;
  update public.teacher_messages set replied_at = coalesce(replied_at, now()),
    reply_message_id = coalesce(reply_message_id, v_reply) where id = v_msg.id;
  insert into public.notifications(user_id, title, body, kind, link)
  values (v_msg.sender_id, 'Мұғалім хабарламаңызға жауап берді', left(v_body,200), 'system', '/cabinet');
  perform public._audit_write('message.reply', 'teacher_message', v_msg.id::text,
    jsonb_build_object('reply_id', v_reply, 'class_name', v_msg.class_name));
  return v_reply;
end $$;

create or replace function public.message_mark_read(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_class text;
begin
  if not public.is_active() then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;
  update public.teacher_messages set read_at = coalesce(read_at, now())
    where id = p_id and recipient_id = auth.uid() and read_at is null returning class_name into v_class;
  if found then
    perform public._audit_write('message.read', 'teacher_message', p_id::text, jsonb_build_object('class_name',v_class));
  elsif not exists (select 1 from public.teacher_messages where id = p_id and recipient_id = auth.uid()) then
    raise sqlstate '42501' using message = 'FORBIDDEN';
  end if;
end $$;

create or replace function public.my_messages(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active() then raise sqlstate '42501' using message = 'FORBIDDEN'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'sender_id',m.sender_id,'recipient_id',m.recipient_id,'audience',m.audience,
    'class_name',m.class_name,'subject_id',m.subject_id,'student_id',m.student_id,
    'title',m.title,'body',m.body,'important',m.important,'read_at',m.read_at,
    'created_at',m.created_at,'delivered_at',m.delivered_at,'replied_at',m.replied_at,
    'reply_to_id',m.reply_to_id,'reply_message_id',m.reply_message_id,'is_mine',m.sender_id=auth.uid(),
    'sender_name',btrim(coalesce(sp.first_name,'')||' '||coalesce(sp.last_name,'')),
    'recipient_name',btrim(coalesce(rp.first_name,'')||' '||coalesce(rp.last_name,''))
  ) order by m.created_at desc)
  from (select * from public.teacher_messages where (sender_id=auth.uid() or recipient_id=auth.uid())
    and (not public.is_teacher() or sender_id=auth.uid() or audience='director' or public.teacher_has_class(class_name))
    order by created_at desc limit least(greatest(coalesce(p_limit,50),1),200)) m
  left join public.profiles sp on sp.id=m.sender_id
  left join public.profiles rp on rp.id=m.recipient_id), '[]'::jsonb);
end $$;

create or replace function public.teacher_message_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_deadline int;
begin
  if not public.is_teacher() then raise sqlstate '42501' using message='FORBIDDEN'; end if;
  select response_deadline_hours into v_deadline from public.teacher_message_monitor_settings where singleton;
  return (select jsonb_build_object(
    'total',count(*), 'unread',count(*) filter(where m.read_at is null and m.replied_at is null and m.delivered_at >= now()-make_interval(hours=>v_deadline)),
    'read_unanswered',count(*) filter(where m.read_at is not null and m.replied_at is null and m.delivered_at >= now()-make_interval(hours=>v_deadline)),
    'replied',count(*) filter(where m.replied_at is not null),
    'overdue',count(*) filter(where m.replied_at is null and m.delivered_at < now()-make_interval(hours=>v_deadline)),
    'response_percent',case when count(*)=0 then null else round(100.0*count(*) filter(where m.replied_at is not null)/count(*),1) end,
    'avg_response_minutes',round(avg(extract(epoch from (m.replied_at-m.delivered_at))/60) filter(where m.replied_at is not null),1),
    'deadline_hours',v_deadline)
    from public.teacher_messages m where m.recipient_id=auth.uid() and m.reply_to_id is null
      and exists(select 1 from public.profiles p where p.id=m.sender_id and p.role in ('parent','student'))
      and public.teacher_has_class(m.class_name));
end $$;

create or replace function public.director_message_deadline() returns int
language plpgsql stable security definer set search_path=public as $$
declare v int;
begin
 if not public.is_director() then raise sqlstate '42501' using message='FORBIDDEN'; end if;
 select response_deadline_hours into v from public.teacher_message_monitor_settings where singleton; return coalesce(v,24);
end $$;

create or replace function public.director_set_message_deadline(p_hours int) returns int
language plpgsql security definer set search_path=public as $$
begin
 if not public.is_director() then raise sqlstate '42501' using message='FORBIDDEN'; end if;
 if p_hours not between 1 and 168 then raise exception 'INVALID_DEADLINE'; end if;
 update public.teacher_message_monitor_settings set response_deadline_hours=p_hours,updated_by=auth.uid(),updated_at=now() where singleton;
 perform public._audit_write('message.deadline.update','teacher_message_monitor_settings','singleton',jsonb_build_object('hours',p_hours));
 return p_hours;
end $$;

create or replace function public.director_teacher_message_monitor(
 p_from date default null,p_to date default null,p_teacher uuid default null,p_class text default '',p_status text default '',p_search text default '') returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare v_deadline int; v_from date:=coalesce(p_from,current_date-29); v_to date:=coalesce(p_to,current_date);
begin
 if not public.is_director() then raise sqlstate '42501' using message='FORBIDDEN'; end if;
 if v_to<v_from or v_to-v_from>400 then raise exception 'INVALID_DATE_RANGE'; end if;
 if upper(coalesce(p_status,'')) not in ('','UNREAD','READ','REPLIED','OVERDUE') then raise exception 'INVALID_STATUS'; end if;
 select response_deadline_hours into v_deadline from public.teacher_message_monitor_settings where singleton;
 return (with base as (
   select m.id,m.class_name,m.recipient_id teacher_id,m.created_at,m.delivered_at,m.read_at,m.replied_at,
    btrim(coalesce(tp.first_name,'')||' '||coalesce(tp.last_name,'')) teacher_name,
    sp.role::text sender_role,
    case when m.replied_at is not null then 'REPLIED' when m.delivered_at<now()-make_interval(hours=>v_deadline) then 'OVERDUE' when m.read_at is null then 'UNREAD' else 'READ' end status,
    case when m.replied_at is null then null else round(extract(epoch from(m.replied_at-m.delivered_at))/60,1) end response_minutes
   from public.teacher_messages m join public.profiles tp on tp.id=m.recipient_id and tp.role='teacher' and not tp.is_blocked
   join public.profiles sp on sp.id=m.sender_id and sp.role in ('parent','student')
   where m.reply_to_id is null and m.created_at>=(v_from::timestamp at time zone 'Asia/Oral') and m.created_at<((v_to+1)::timestamp at time zone 'Asia/Oral')
    and (p_teacher is null or m.recipient_id=p_teacher) and (coalesce(p_class,'')='' or m.class_name=p_class)
    and (coalesce(p_search,'')='' or tp.first_name||' '||tp.last_name ilike '%'||p_search||'%' or m.class_name ilike '%'||p_search||'%')
 ), filtered as (select * from base), stats as (
   select count(*) total,count(*) filter(where status='UNREAD') unread,count(*) filter(where status='READ') read_unanswered,
    count(*) filter(where status='REPLIED') replied,count(*) filter(where status='OVERDUE') overdue,
    case when count(*)=0 then null else round(100.0*count(*) filter(where status='REPLIED')/count(*),1) end response_percent,
    round(avg(response_minutes) filter(where response_minutes is not null),1) avg_response_minutes from filtered
 ), displayed as (
   select * from filtered where upper(coalesce(p_status,''))='' or status=upper(p_status)
 ), classes as (
   select ac.class_name,assigned.teacher_id,assigned.teacher_name,
    count(distinct b.id) total,count(distinct b.id) filter(where b.status='UNREAD') unread,count(distinct b.id) filter(where b.status='READ') read_unanswered,
    count(distinct b.id) filter(where b.status='REPLIED') replied,count(distinct b.id) filter(where b.status='OVERDUE') overdue,
    case when count(distinct b.id)=0 then null else round(100.0*count(distinct b.id) filter(where b.status='REPLIED')/count(distinct b.id),1) end response_percent
   from (select distinct class_name from public.class_members) ac
   left join lateral (select min(x.teacher_id::text)::uuid teacher_id,string_agg(x.teacher_name,', ' order by x.teacher_name) teacher_name from (
     select distinct ta.teacher_id,btrim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')) teacher_name
     from public.teacher_assignments ta cross join lateral unnest(ta.classes) u(class_name)
     join public.profiles p on p.id=ta.teacher_id and p.role='teacher' and not p.is_blocked
     where u.class_name=ac.class_name) x) assigned on true
   left join filtered b on b.class_name=ac.class_name group by ac.class_name,assigned.teacher_id,assigned.teacher_name
 ), teachers as (
   select distinct p.id,btrim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')) name from public.profiles p
   join public.teacher_assignments ta on ta.teacher_id=p.id where p.role='teacher' and not p.is_blocked
 )
 select jsonb_build_object('deadline_hours',v_deadline,'stats',(select to_jsonb(stats) from stats),
  'rows',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'class_name',d.class_name,'teacher_id',d.teacher_id,'teacher_name',d.teacher_name,'sender_role',d.sender_role,'created_at',d.created_at,'delivered_at',d.delivered_at,'read_at',d.read_at,'replied_at',d.replied_at,'response_minutes',d.response_minutes,'status',d.status) order by d.created_at desc) from displayed d),'[]'::jsonb),
  'classes',coalesce((select jsonb_agg(to_jsonb(classes) order by class_name) from classes),'[]'::jsonb),
  'teachers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from teachers),'[]'::jsonb)));
end $$;

create or replace function public.dispatch_teacher_message_reminders() returns int
language plpgsql security definer set search_path=public as $$
declare v_deadline int; v_count int;
begin
 select response_deadline_hours into v_deadline from public.teacher_message_monitor_settings where singleton;
 with overdue as (
  select m.id,m.recipient_id teacher_id,m.class_name from public.teacher_messages m join public.profiles s on s.id=m.sender_id and s.role in ('parent','student')
  where m.reply_to_id is null and m.replied_at is null and m.delivered_at<now()-make_interval(hours=>v_deadline)
 ), targets as (
  select o.id message_id,o.teacher_id recipient_id,'teacher'::text recipient_kind,o.class_name from overdue o
  union all select o.id,d.id,'director',o.class_name from overdue o cross join public.profiles d where d.role='director' and not d.is_blocked
 ), inserted as (
  insert into public.teacher_message_reminders(message_id,recipient_id,recipient_kind)
  select message_id,recipient_id,recipient_kind from targets on conflict do nothing returning message_id,recipient_id,recipient_kind
 )
 insert into public.notifications(user_id,title,body,kind,link)
 select i.recipient_id,case when i.recipient_kind='teacher' then 'Жауап күткен хабарлама мерзімі өтті' else 'Мерзімі өткен мұғалім хабарламасы' end,
  'Сынып '||coalesce(t.class_name,'—')||' · '||v_deadline||' сағаттан астам жауап күтілуде','system',
  case when i.recipient_kind='teacher' then '/teacher/messages' else '/direktor-admin/message-monitor' end
 from inserted i join targets t on t.message_id=i.message_id and t.recipient_id=i.recipient_id and t.recipient_kind=i.recipient_kind;
 get diagnostics v_count=row_count; return v_count;
end $$;

create or replace function public.audit_teacher_message_create() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if exists(select 1 from public.profiles where id=new.sender_id and role in ('parent','student')) then
  perform public._audit_write('message.created','teacher_message',new.id::text,jsonb_build_object('class_name',new.class_name));
 end if; return new;
end $$;
drop trigger if exists teacher_message_create_audit on public.teacher_messages;
create trigger teacher_message_create_audit after insert on public.teacher_messages for each row execute function public.audit_teacher_message_create();

revoke all on function public.teacher_message_reply(uuid,text),public.teacher_message_stats(),public.director_message_deadline(),public.director_set_message_deadline(int),public.director_teacher_message_monitor(date,date,uuid,text,text,text),public.dispatch_teacher_message_reminders(),public.audit_teacher_message_create() from public,anon;
grant execute on function public.teacher_message_reply(uuid,text),public.teacher_message_stats(),public.director_message_deadline(),public.director_set_message_deadline(int),public.director_teacher_message_monitor(date,date,uuid,text,text,text) to authenticated;
revoke all on function public.dispatch_teacher_message_reminders() from authenticated;
revoke all on function public.my_messages(int),public.message_mark_read(uuid) from public,anon;
grant execute on function public.my_messages(int),public.message_mark_read(uuid) to authenticated;
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  perform cron.unschedule(jobid) from cron.job where jobname='teacher-message-overdue-reminders';
  perform cron.schedule('teacher-message-overdue-reminders','*/5 * * * *','select public.dispatch_teacher_message_reminders()');
 end if;
exception when undefined_table or undefined_function or insufficient_privilege then
 raise notice 'pg_cron unavailable; schedule dispatch_teacher_message_reminders() every five minutes.';
end $$;
select pg_notify('pgrst','reload schema');

