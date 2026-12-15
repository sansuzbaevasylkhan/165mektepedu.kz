-- Automatic, append-only assessment audit records and result announcements for linked parents.
create or replace function public.assessment_audit_assessment_change() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_action text; v_old jsonb := '{}'::jsonb;
begin
 if tg_op='INSERT' then
   v_action:=case when new.status='published' then 'published' else 'created' end;
 else
   v_old:=jsonb_build_object('title',old.title,'status',old.status,'max_score',old.max_score,'duration_minutes',old.duration_minutes,'starts_at',old.starts_at,'ends_at',old.ends_at);
   v_action:=case when old.status is distinct from new.status then 'status_changed' else 'updated' end;
 end if;
 insert into public.assessment_audit_logs(actor_id,assessment_id,action,old_value,new_value)
 values(auth.uid(),new.id,v_action,v_old,jsonb_build_object('title',new.title,'status',new.status,'max_score',new.max_score,'duration_minutes',new.duration_minutes,'starts_at',new.starts_at,'ends_at',new.ends_at));
 return new;
end $$;
drop trigger if exists assessment_audit_on_change on public.assessments;
create trigger assessment_audit_on_change after insert or update of status,title,max_score,duration_minutes,starts_at,ends_at on public.assessments
for each row execute function public.assessment_audit_assessment_change();

create or replace function public.assessment_audit_result_change() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_assessment uuid; v_old jsonb := '{}'::jsonb; v_action text;
begin
 select assessment_id into v_assessment from public.assessment_attempts where id=new.attempt_id;
 if tg_op='UPDATE' then v_old:=jsonb_build_object('score',old.score,'published',old.published_at is not null); end if;
 v_action:=case when new.published_at is not null and (tg_op='INSERT' or old.published_at is null) then 'result_published' else 'result_changed' end;
 insert into public.assessment_audit_logs(actor_id,assessment_id,attempt_id,action,old_value,new_value)
 values(auth.uid(),v_assessment,new.attempt_id,v_action,v_old,jsonb_build_object('score',new.score,'published',new.published_at is not null));
 return new;
end $$;
drop trigger if exists assessment_audit_result on public.assessment_results;
create trigger assessment_audit_result after insert or update of score,published_at on public.assessment_results
for each row execute function public.assessment_audit_result_change();

create or replace function public.assessment_notify_parents_result() returns trigger
language plpgsql security definer set search_path=public as $$
declare v_title text; v_student uuid; v_assessment public.assessments%rowtype;
begin
 if new.published_at is null or (tg_op='UPDATE' and old.published_at is not null) then return new; end if;
 select t.student_id into v_student from public.assessment_attempts t where t.id=new.attempt_id;
 select a.* into v_assessment from public.assessment_attempts t join public.assessments a on a.id=t.assessment_id where t.id=new.attempt_id;
 v_title:=case when v_assessment.assessment_type='bjb' then 'БЖБ нәтижесі жарияланды' else 'ТЖБ нәтижесі жарияланды' end;
 insert into public.notifications(user_id,title,body,kind,link)
 select l.parent_id,v_title,v_assessment.title,'task','/cabinet'
 from public.parent_student_links l where l.student_id=v_student and l.status='approved';
 return new;
end $$;
drop trigger if exists assessment_parent_result_notification on public.assessment_results;
create trigger assessment_parent_result_notification after insert or update of published_at on public.assessment_results
for each row execute function public.assessment_notify_parents_result();
