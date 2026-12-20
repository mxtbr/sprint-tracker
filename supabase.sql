-- Sprint tracker: schema for Supabase (Postgres)
-- Run once in Supabase Dashboard > SQL Editor. Safe to run again.

-- 1) Who may use the app. Add people with: insert into public.allowed_emails values ('name@company.com','editor');
--    role: 'admin' and 'editor' can change data, 'viewer' can only read.
create table if not exists public.allowed_emails (
  email text primary key,
  role  text not null default 'editor' check (role in ('viewer','editor','admin'))
);

-- 2) All app data: one row per task / sprint / member / project.
create table if not exists public.docs (
  col        text        not null,   -- 'tasks' | 'sprints' | 'members' | 'projects'
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);
create index if not exists docs_task_sprint on public.docs ((data->>'sprint')) where col = 'tasks';
alter table public.docs replica identity full;   -- lets realtime send deletes with their col

-- 3) Row level security: nobody sees or changes anything unless their verified email is in allowed_emails.
alter table public.docs           enable row level security;
alter table public.allowed_emails enable row level security;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.allowed_emails where lower(email) = lower(auth.jwt() ->> 'email')
$$;

drop policy if exists docs_read   on public.docs;
drop policy if exists docs_insert on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;
create policy docs_read   on public.docs for select to authenticated using (public.my_role() is not null);
create policy docs_insert on public.docs for insert to authenticated with check (public.my_role() in ('editor','admin'));
create policy docs_update on public.docs for update to authenticated using (public.my_role() in ('editor','admin')) with check (public.my_role() in ('editor','admin'));
create policy docs_delete on public.docs for delete to authenticated using (public.my_role() in ('editor','admin'));

drop policy if exists allowed_self on public.allowed_emails;
create policy allowed_self on public.allowed_emails for select to authenticated using (lower(email) = lower(auth.jwt() ->> 'email'));

-- 4) Merge a patch into one document; false when it does not exist (the app shows "task was deleted").
create or replace function public.merge_doc(p_col text, p_id text, p_patch jsonb) returns boolean
language sql as $$
  with u as (
    update public.docs set data = data || p_patch, updated_at = now()
    where col = p_col and id = p_id returning 1
  ) select exists (select 1 from u)
$$;

-- 5) Privileges: anonymous visitors get nothing.
revoke all on public.docs, public.allowed_emails from anon;
grant select, insert, update, delete on public.docs to authenticated;
grant select on public.allowed_emails to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.merge_doc(text, text, jsonb) to authenticated;
revoke execute on function public.my_role() from anon;
revoke execute on function public.merge_doc(text, text, jsonb) from anon;

-- 6) Live updates between people (skipped if realtime is not installed).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.docs;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- 7) Your first admin (replace the email, then run):
-- insert into public.allowed_emails (email, role) values ('you@company.com', 'admin') on conflict (email) do update set role = excluded.role;
