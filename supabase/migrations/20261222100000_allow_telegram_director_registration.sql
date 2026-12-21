-- Allow the single explicitly authorized director phone to self-register
-- after Telegram contact verification. Existing accounts and registrations
-- are preserved; rerunning this migration is safe.
begin;

insert into public.director_signup_allowlist (phone)
values ('+77781032677')
on conflict (phone) do nothing;

commit;
