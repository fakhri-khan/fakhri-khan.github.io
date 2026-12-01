-- BASMIR Lab Attendance. Run through a Supabase migration as the database owner.
-- No passwords, API secrets, or plaintext activation codes belong in this file.
create schema if not exists lab_private;
revoke all on schema lab_private from public, anon;
grant usage on schema lab_private to authenticated, service_role;
create table if not exists lab_private.supervisor_emails (
  email text primary key check (email=lower(trim(email))),
  created_at timestamptz not null default now()
);
alter table lab_private.supervisor_emails enable row level security;
revoke all on lab_private.supervisor_emails from public, anon, authenticated;
insert into lab_private.supervisor_emails(email) values ('fakhri.khan@kfupm.edu.sa') on conflict do nothing;

-- BASMIR Lab Attendance, Supabase / PostgreSQL.
-- Run in the Supabase SQL Editor as the project database owner.
-- Re-running updates functions and policies without deleting attendance records.

create table if not exists public.lab_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.lab_settings (
  id boolean primary key default true check (id),
  lab_name text not null default 'BASMIR Lab',
  time_zone text not null default 'Asia/Riyadh'
);
insert into public.lab_settings(id) values (true) on conflict do nothing;

create table if not exists public.lab_members (
  id uuid primary key default gen_random_uuid(),
  student_id text not null unique check (length(trim(student_id)) between 1 and 40),
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  email text not null unique check (email = lower(trim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(email) <= 254),
  program text not null default '' check (length(program) <= 80),
  project text not null default '' check (length(project) <= 160),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.lab_sessions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.lab_members(id) on delete restrict,
  check_in timestamptz not null default now(),
  check_out timestamptz,
  lab_date date not null,
  note text not null default '' check (length(note) <= 1000),
  constraint lab_session_time_order check (check_out is null or check_out >= check_in)
);
-- Existing visits keep NULL IPs because past request addresses cannot be reconstructed.
alter table public.lab_sessions add column if not exists check_in_ip inet;
alter table public.lab_sessions add column if not exists check_out_ip inet;
comment on column public.lab_sessions.check_in_ip is 'Public client IP captured from the check-in request.';
comment on column public.lab_sessions.check_out_ip is 'Public client IP captured from the check-out request. Timestamp corrections preserve this value.';

create unique index if not exists lab_one_open_visit on public.lab_sessions(member_id) where check_out is null;
create index if not exists lab_sessions_by_date on public.lab_sessions(lab_date, member_id);
create index if not exists lab_sessions_by_member on public.lab_sessions(member_id, check_in desc);
create table if not exists public.lab_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  session_id uuid references public.lab_sessions(id),
  action text not null,
  reason text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

alter table public.lab_admins enable row level security;
alter table public.lab_settings enable row level security;
alter table public.lab_members enable row level security;
alter table public.lab_sessions enable row level security;
alter table public.lab_audit enable row level security;

create or replace function lab_private.lab_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.lab_admins where user_id = (select auth.uid()))
    or exists (
      select 1 from auth.users u join lab_private.supervisor_emails s on s.email=lower(u.email)
      where u.id=(select auth.uid()) and u.email_confirmed_at is not null
    )
  );
$$;
create or replace function lab_private.lab_my_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.lab_members m
  join auth.users u on lower(u.email) = m.email
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
$$;

-- Read policies also protect direct REST access. Writes use the guarded functions below.
drop policy if exists lab_admin_self on public.lab_admins;
create policy lab_admin_self on public.lab_admins for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists lab_settings_read on public.lab_settings;
create policy lab_settings_read on public.lab_settings for select to authenticated using ((select lab_private.lab_is_admin()) or (select lab_private.lab_my_member_id()) is not null);
drop policy if exists lab_member_read on public.lab_members;
create policy lab_member_read on public.lab_members for select to authenticated using ((select lab_private.lab_is_admin()) or id = (select lab_private.lab_my_member_id()));
drop policy if exists lab_session_read on public.lab_sessions;
create policy lab_session_read on public.lab_sessions for select to authenticated using ((select lab_private.lab_is_admin()) or member_id = (select lab_private.lab_my_member_id()));
drop policy if exists lab_audit_read on public.lab_audit;
create policy lab_audit_read on public.lab_audit for select to authenticated using ((select lab_private.lab_is_admin()));

revoke all on public.lab_admins, public.lab_settings, public.lab_members, public.lab_sessions, public.lab_audit from anon, authenticated;
grant select on public.lab_admins, public.lab_settings, public.lab_members, public.lab_sessions, public.lab_audit to authenticated;

create or replace function lab_private.lab_get_data(p_start date, p_end date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := lab_private.lab_is_admin();
  v_member uuid := lab_private.lab_my_member_id();
  v_settings public.lab_settings;
  v_today date;
begin
  if auth.uid() is null then raise exception 'Sign in to continue.'; end if;
  if not v_admin and v_member is null then raise exception 'Your account is not on the lab roster. Ask your supervisor to register it.'; end if;
  if p_start is null or p_end is null or p_start > p_end then raise exception 'Choose a valid date range.'; end if;
  select * into strict v_settings from public.lab_settings where id;
  v_today := (now() at time zone v_settings.time_zone)::date;
  return jsonb_build_object(
    'is_admin', v_admin, 'member_id', v_member,
    'lab_name', v_settings.lab_name, 'time_zone', v_settings.time_zone,
    'members', (select coalesce(jsonb_agg(to_jsonb(m) order by m.full_name), '[]'::jsonb) from public.lab_members m where v_admin or m.id = v_member),
    'sessions', (select coalesce(jsonb_agg(to_jsonb(s) order by s.check_in desc), '[]'::jsonb) from public.lab_sessions s
      where (v_admin or s.member_id = v_member)
        and (s.lab_date between p_start and p_end or s.lab_date between date_trunc('month',v_today)::date and v_today or s.lab_date between v_today - 6 and v_today or s.check_out is null)),
    'audit', case when v_admin then (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]'::jsonb)
      from (select * from public.lab_audit order by created_at desc limit 20) a) else '[]'::jsonb end
  );
end;
$$;

-- The hosted gateway supplies these request headers. No client body field accepts an IP.
-- Prefer Cloudflare's single client address, with the documented PostgREST XFF fallback.
create or replace function lab_private.lab_request_ip() returns inet
language plpgsql stable security invoker set search_path = '' as $$
declare v_headers jsonb; v_address text;
begin
  v_headers := coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
  v_address := nullif(btrim(v_headers->>'cf-connecting-ip'),'');
  if v_address is null then
    v_address := nullif(btrim(split_part(v_headers->>'x-forwarded-for',',',1)),'');
  end if;
  if v_address is null or position('/' in v_address)>0 then return null; end if;
  return v_address::inet;
exception when invalid_text_representation then
  -- Missing or malformed gateway information must not prevent recording attendance.
  return null;
end;
$$;
revoke all on function lab_private.lab_request_ip() from public,anon,authenticated,service_role;

create or replace function lab_private.lab_check_in(p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid := lab_private.lab_my_member_id();
  v_session public.lab_sessions;
  v_zone text;
begin
  if auth.uid() is null or v_member is null then raise exception 'Only activated student accounts can check in.'; end if;
  -- Serialize changes for this student across concurrent tabs or requests.
  perform 1 from public.lab_members where id = v_member and active for update;
  if not found then raise exception 'Your attendance access is inactive. Contact your supervisor.'; end if;
  if exists(select 1 from public.lab_sessions where member_id=v_member and check_out is null) then raise exception 'You already have an open visit. Check out first.'; end if;
  if coalesce(p_note,'') !~ '[^[:space:]]' then raise exception 'Describe what you are working on before checking in.'; end if;
  if length(coalesce(p_note,'')) > 1000 then raise exception 'Visit notes can contain at most 1000 characters.'; end if;
  select time_zone into strict v_zone from public.lab_settings where id;
  insert into public.lab_sessions(member_id, check_in, lab_date, note, check_in_ip)
    values (v_member, statement_timestamp(), (statement_timestamp() at time zone v_zone)::date, trim(coalesce(p_note,'')), lab_private.lab_request_ip()) returning * into v_session;
  return to_jsonb(v_session);
end;
$$;

create or replace function lab_private.lab_check_out() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member uuid := lab_private.lab_my_member_id(); v_session public.lab_sessions;
begin
  if auth.uid() is null or v_member is null then raise exception 'Sign in with your registered student account.'; end if;
  perform 1 from public.lab_members where id=v_member for update;
  select * into v_session from public.lab_sessions where member_id=v_member and check_out is null for update;
  if not found then raise exception 'You do not have an open visit.'; end if;
  if statement_timestamp()-v_session.check_in > interval '24 hours' then raise exception 'This visit has been open for more than 24 hours. Ask your supervisor to correct the missed checkout.'; end if;
  update public.lab_sessions set check_out=statement_timestamp(),check_out_ip=lab_private.lab_request_ip() where id=v_session.id returning * into v_session;
  return to_jsonb(v_session);
end;
$$;

create or replace function lab_private.lab_save_member(p_id uuid, p_student_id text, p_name text, p_email text, p_program text, p_project text, p_active boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_member public.lab_members; v_before jsonb;
begin
  if not lab_private.lab_is_admin() then raise exception 'Supervisor access is required.'; end if;
  if p_active is null or nullif(trim(p_name),'') is null or nullif(trim(p_student_id),'') is null or nullif(trim(p_email),'') is null then raise exception 'Name, student ID, and email are required.'; end if;
  if p_id is null then
    insert into public.lab_members(student_id,full_name,email,program,project,active)
      values(trim(p_student_id),trim(p_name),lower(trim(p_email)),trim(coalesce(p_program,'')),trim(coalesce(p_project,'')),p_active) returning * into v_member;
  else
    select to_jsonb(m) into v_before from public.lab_members m where id=p_id for update;
    if not found then raise exception 'Student was not found.'; end if;
    update public.lab_members set student_id=trim(p_student_id),full_name=trim(p_name),email=lower(trim(p_email)),program=trim(coalesce(p_program,'')),project=trim(coalesce(p_project,'')),active=p_active where id=p_id returning * into v_member;
  end if;
  insert into public.lab_audit(actor_id,action,reason,before_data,after_data)
    values(auth.uid(),case when p_id is null then 'Student added' else 'Student updated' end,'Roster update',v_before,to_jsonb(v_member));
  return to_jsonb(v_member);
exception when unique_violation then raise exception 'That email or student ID is already registered.';
end;
$$;

create or replace function lab_private.lab_correct_session(p_id uuid, p_check_in timestamptz, p_check_out timestamptz, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_before public.lab_sessions; v_after public.lab_sessions; v_zone text; v_member uuid;
begin
  if not lab_private.lab_is_admin() then raise exception 'Supervisor access is required.'; end if;
  if length(trim(coalesce(p_reason,''))) < 5 or length(p_reason) > 1000 then raise exception 'Give a correction reason of 5 to 1000 characters.'; end if;
  if p_check_in is null or (p_check_out is not null and p_check_out < p_check_in) then raise exception 'Check-out must be on or after check-in.'; end if;
  if p_check_in > statement_timestamp() + interval '1 minute' or p_check_out > statement_timestamp() + interval '1 minute' then raise exception 'Attendance times cannot be in the future.'; end if;
  select member_id into v_member from public.lab_sessions where id=p_id;
  if not found then raise exception 'Visit was not found.'; end if;
  -- Match the lock order used by check-in/out.
  perform 1 from public.lab_members where id=v_member for update;
  select * into strict v_before from public.lab_sessions where id=p_id for update;
  if p_check_out is null and exists(select 1 from public.lab_sessions where member_id=v_member and id<>p_id and check_out is null) then raise exception 'This student already has another open visit.'; end if;
  if exists(select 1 from public.lab_sessions s where s.member_id=v_member and s.id<>p_id
    and s.check_in < coalesce(p_check_out,'infinity'::timestamptz)
    and coalesce(s.check_out,'infinity'::timestamptz) > p_check_in) then raise exception 'This correction would overlap another visit for this student.'; end if;
  select time_zone into strict v_zone from public.lab_settings where id;
  update public.lab_sessions set check_in=p_check_in,check_out=p_check_out,lab_date=(p_check_in at time zone v_zone)::date where id=p_id returning * into v_after;
  insert into public.lab_audit(actor_id,session_id,action,reason,before_data,after_data)
    values(auth.uid(),p_id,'Visit corrected',trim(p_reason),to_jsonb(v_before),to_jsonb(v_after));
  return to_jsonb(v_after);
end;
$$;

-- PostgreSQL grants function execution to PUBLIC by default. Remove it explicitly.
revoke all on function lab_private.lab_is_admin() from public, anon;
revoke all on function lab_private.lab_my_member_id() from public, anon;
revoke all on function lab_private.lab_get_data(date,date) from public, anon;
revoke all on function lab_private.lab_check_in(text) from public, anon;
revoke all on function lab_private.lab_check_out() from public, anon;
revoke all on function lab_private.lab_save_member(uuid,text,text,text,text,text,boolean) from public, anon;
revoke all on function lab_private.lab_correct_session(uuid,timestamptz,timestamptz,text) from public, anon;
grant execute on function lab_private.lab_is_admin(),lab_private.lab_my_member_id(),lab_private.lab_get_data(date,date),lab_private.lab_check_in(text),lab_private.lab_check_out(),lab_private.lab_save_member(uuid,text,text,text,text,text,boolean),lab_private.lab_correct_session(uuid,timestamptz,timestamptz,text) to authenticated;



create index if not exists lab_audit_actor_idx on public.lab_audit(actor_id);
create index if not exists lab_audit_session_idx on public.lab_audit(session_id);

create table if not exists lab_private.activation_codes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.lab_members(id) on delete cascade,
  email text not null check (email=lower(trim(email))),
  account_role text not null check (account_role in ('student','supervisor')),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now()+interval '7 days'),
  redeemed_at timestamptz,
  redeemed_user_id uuid references auth.users(id),
  revoked_at timestamptz,
  check ((account_role='student' and member_id is not null) or (account_role='supervisor' and member_id is null))
);
alter table lab_private.activation_codes enable row level security;
revoke all on lab_private.activation_codes from public,anon,authenticated;
create index if not exists lab_activation_member_idx on lab_private.activation_codes(member_id);
create index if not exists lab_activation_creator_idx on lab_private.activation_codes(created_by);
create index if not exists lab_activation_user_idx on lab_private.activation_codes(redeemed_user_id);

create or replace function lab_private.lab_issue_activation(p_member_id uuid,p_code_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.lab_members; c lab_private.activation_codes;
begin
  if auth.uid() is null or not lab_private.lab_is_admin() then raise exception 'Supervisor access is required.'; end if;
  if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid activation request.'; end if;
  select * into m from public.lab_members where id=p_member_id and active for update;
  if not found then raise exception 'An active student is required.'; end if;
  if exists(select 1 from auth.users where lower(email)=m.email and email_confirmed_at is not null) then raise exception 'This account is already activated. The student can sign in.'; end if;
  update lab_private.activation_codes set revoked_at=now() where member_id=m.id and redeemed_at is null and revoked_at is null;
  insert into lab_private.activation_codes(member_id,email,account_role,code_hash,created_by)
    values(m.id,m.email,'student',p_code_hash,auth.uid()) returning * into c;
  insert into public.lab_audit(actor_id,action,reason,after_data) values(auth.uid(),'Activation code issued','Student account activation',jsonb_build_object('member_id',m.id,'expires_at',c.expires_at));
  return jsonb_build_object('id',c.id,'email',c.email,'expires_at',c.expires_at);
end;
$$;

-- These three functions are callable only by the enrollment Edge Function's server role.
create or replace function lab_private.lab_consume_activation(p_email text,p_code_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c lab_private.activation_codes; v_user uuid; v_confirmed timestamptz;
begin
  select * into c from lab_private.activation_codes where email=lower(trim(p_email)) and code_hash=p_code_hash for update;
  if not found or c.redeemed_at is not null or c.revoked_at is not null or c.expires_at<=now() then raise exception 'Invalid or expired activation code.'; end if;
  if c.account_role='student' and not exists(select 1 from public.lab_members where id=c.member_id and email=c.email and active) then raise exception 'Your attendance access is inactive. Contact your supervisor.'; end if;
  if c.account_role='supervisor' and not exists(select 1 from lab_private.supervisor_emails where email=c.email) then raise exception 'Invalid activation request.'; end if;
  select id,email_confirmed_at into v_user,v_confirmed from auth.users where lower(email)=c.email;
  if v_confirmed is not null then raise exception 'This account is already activated. Sign in with your password.'; end if;
  update lab_private.activation_codes set redeemed_at=now() where id=c.id;
  return jsonb_build_object('id',c.id,'email',c.email,'existing_user_id',v_user);
end;
$$;

create or replace function lab_private.lab_complete_activation(p_id uuid,p_code_hash text,p_user_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare c lab_private.activation_codes;
begin
  select * into c from lab_private.activation_codes where id=p_id and code_hash=p_code_hash and redeemed_at is not null for update;
  if not found then raise exception 'Activation was not found.'; end if;
  if not exists(select 1 from auth.users where id=p_user_id and lower(email)=c.email and email_confirmed_at is not null) then raise exception 'Account verification did not complete.'; end if;
  if c.redeemed_user_id is null then
    update lab_private.activation_codes set redeemed_user_id=p_user_id where id=c.id;
    insert into public.lab_audit(actor_id,action,reason) values(p_user_id,'Account activated','Supervisor-issued activation code');
  end if;
end;
$$;

create or replace function lab_private.lab_release_activation(p_id uuid,p_code_hash text) returns void
language plpgsql security definer set search_path='' as $$
begin
  update lab_private.activation_codes c set redeemed_at=null
    where c.id=p_id and c.code_hash=p_code_hash and c.redeemed_user_id is null
      and not exists(select 1 from auth.users u where lower(u.email)=c.email and u.email_confirmed_at is not null);
end;
$$;

revoke all on function lab_private.lab_issue_activation(uuid,text) from public,anon;
grant execute on function lab_private.lab_issue_activation(uuid,text) to authenticated;
revoke all on function lab_private.lab_consume_activation(text,text),lab_private.lab_complete_activation(uuid,text,uuid),lab_private.lab_release_activation(uuid,text) from public,anon,authenticated;
grant execute on function lab_private.lab_consume_activation(text,text),lab_private.lab_complete_activation(uuid,text,uuid),lab_private.lab_release_activation(uuid,text) to service_role;

create or replace function public.lab_is_admin() returns boolean
language sql security invoker set search_path='' as $$ select lab_private.lab_is_admin(); $$;
revoke all on function public.lab_is_admin() from public,anon,authenticated;
grant execute on function public.lab_is_admin() to authenticated;

create or replace function public.lab_my_member_id() returns uuid
language sql security invoker set search_path='' as $$ select lab_private.lab_my_member_id(); $$;
revoke all on function public.lab_my_member_id() from public,anon,authenticated;
grant execute on function public.lab_my_member_id() to authenticated;

create or replace function public.lab_get_data(p_start date,p_end date) returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_get_data(p_start,p_end); $$;
revoke all on function public.lab_get_data(date,date) from public,anon,authenticated;
grant execute on function public.lab_get_data(date,date) to authenticated;

create or replace function public.lab_check_in(p_note text default '') returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_check_in(p_note); $$;
revoke all on function public.lab_check_in(text) from public,anon,authenticated;
grant execute on function public.lab_check_in(text) to authenticated;

create or replace function public.lab_check_out() returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_check_out(); $$;
revoke all on function public.lab_check_out() from public,anon,authenticated;
grant execute on function public.lab_check_out() to authenticated;

create or replace function public.lab_save_member(p_id uuid,p_student_id text,p_name text,p_email text,p_program text,p_project text,p_active boolean) returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_save_member(p_id,p_student_id,p_name,p_email,p_program,p_project,p_active); $$;
revoke all on function public.lab_save_member(uuid,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.lab_save_member(uuid,text,text,text,text,text,boolean) to authenticated;

create or replace function public.lab_correct_session(p_id uuid,p_check_in timestamptz,p_check_out timestamptz,p_reason text) returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_correct_session(p_id,p_check_in,p_check_out,p_reason); $$;
revoke all on function public.lab_correct_session(uuid,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.lab_correct_session(uuid,timestamptz,timestamptz,text) to authenticated;

create or replace function public.lab_issue_activation(p_member_id uuid,p_code_hash text) returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_issue_activation(p_member_id,p_code_hash); $$;
revoke all on function public.lab_issue_activation(uuid,text) from public,anon,authenticated;
grant execute on function public.lab_issue_activation(uuid,text) to authenticated;

create or replace function public.lab_consume_activation(p_email text,p_code_hash text) returns jsonb
language sql security invoker set search_path='' as $$ select lab_private.lab_consume_activation(p_email,p_code_hash); $$;
revoke all on function public.lab_consume_activation(text,text) from public,anon,authenticated;
grant execute on function public.lab_consume_activation(text,text) to service_role;

create or replace function public.lab_complete_activation(p_id uuid,p_code_hash text,p_user_id uuid) returns void
language sql security invoker set search_path='' as $$ select lab_private.lab_complete_activation(p_id,p_code_hash,p_user_id); $$;
revoke all on function public.lab_complete_activation(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.lab_complete_activation(uuid,text,uuid) to service_role;

create or replace function public.lab_release_activation(p_id uuid,p_code_hash text) returns void
language sql security invoker set search_path='' as $$ select lab_private.lab_release_activation(p_id,p_code_hash); $$;
revoke all on function public.lab_release_activation(uuid,text) from public,anon,authenticated;
grant execute on function public.lab_release_activation(uuid,text) to service_role;
