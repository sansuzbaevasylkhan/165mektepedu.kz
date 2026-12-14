-- Жоспарланған директор хабарландыруларын пайдаланушының сұрауына тәуелсіз жариялау.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'school-alert-scheduled-dispatch';
    perform cron.schedule(
      'school-alert-scheduled-dispatch',
      '* * * * *',
      'select public.alert_dispatch_due()'
    );
  end if;
exception when undefined_table or undefined_function or insufficient_privilege then
  raise notice 'pg_cron unavailable; schedule public.alert_dispatch_due() every minute.';
end $$;
