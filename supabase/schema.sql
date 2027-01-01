-- Personal care app: Supabase schema. Same project as the Chores app (same sign-in). All tables are prefixed personal_care_,
-- so nothing else is touched. Safe to run again (idempotent). Every row belongs to one user (owner_id = auth.uid());
-- row-level security lets only the owner read or write it, and the anon (logged-out) role has no access at all.
-- The app also fills in the starting items the first time you sign in, so running this file is optional once it has been applied.
create extension if not exists pgcrypto;

-- Daily tab: the things to tick off every day
create table if not exists public.personal_care_daily_items (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  period      text not null default 'morning' check (period in ('morning','afternoon','evening')),
  title       text not null check (length(btrim(title)) between 1 and 200),
  note        text check (note is null or length(note) <= 500),
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- Upgrade existing databases that only allowed morning and evening.
alter table public.personal_care_daily_items drop constraint if exists personal_care_daily_items_period_check;
alter table public.personal_care_daily_items add constraint personal_care_daily_items_period_check
  check (period in ('morning','afternoon','evening'));

-- Retired daily items are hidden from the checklist but kept with their original title and history.
alter table public.personal_care_daily_items add column if not exists retired_on date;

create index if not exists personal_care_daily_items_owner_idx on public.personal_care_daily_items (owner_id, period, sort_order);

-- One row = "this item was ticked on this day" (Europe/Dublin date). Unticking deletes the row; tomorrow starts fresh.
create table if not exists public.personal_care_daily_logs (
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_id     uuid not null references public.personal_care_daily_items(id) on delete cascade,
  log_date    date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (owner_id, item_id, log_date)
);
create index if not exists personal_care_daily_logs_item_idx on public.personal_care_daily_logs (item_id);
create index if not exists personal_care_daily_logs_day_idx on public.personal_care_daily_logs (owner_id, log_date);

-- Weekly & Grooming tab. next due = last_done + interval_days (worked out in the app);
-- weekday (0 = Sunday ... 6 = Saturday) is optional: the job is due on that day of the week.
create table if not exists public.personal_care_grooming_jobs (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title         text not null check (length(btrim(title)) between 1 and 200),
  interval_days int not null default 7 check (interval_days between 1 and 366),
  weekday       smallint check (weekday between 0 and 6),
  last_done     date,
  note          text check (note is null or length(note) <= 500),
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists personal_care_grooming_jobs_owner_idx on public.personal_care_grooming_jobs (owner_id, sort_order);

-- Health tab: the plantar verruca treatment status (one row per user) ...
create table if not exists public.personal_care_verruca_state (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  stage       text not null default '' check (length(stage) <= 300),
  next_steps  text check (next_steps is null or length(next_steps) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ... and its weekly progress log
create table if not exists public.personal_care_verruca_logs (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  log_date    date not null default current_date,
  note        text not null default '' check (length(note) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists personal_care_verruca_logs_owner_idx on public.personal_care_verruca_logs (owner_id, log_date desc);

-- Health tab: check-ups (flu vaccine, dentist, GP ...). next due = due_on if set (and after last_date), else last_date + interval_months.
create table if not exists public.personal_care_checkups (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title           text not null check (length(btrim(title)) between 1 and 200),
  interval_months smallint check (interval_months between 1 and 120),
  last_date       date,
  due_on          date,
  note            text check (note is null or length(note) <= 500),
  sort_order      int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists personal_care_checkups_owner_idx on public.personal_care_checkups (owner_id, sort_order);

-- updated_at
create or replace function public.personal_care_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- Row-level security: owner only
do $$
declare t text;
begin
  foreach t in array array['personal_care_daily_items','personal_care_daily_logs','personal_care_grooming_jobs',
                           'personal_care_verruca_state','personal_care_verruca_logs','personal_care_checkups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.personal_care_touch()', t || '_touch', t);
    execute format('drop policy if exists "owner select" on public.%I', t);
    execute format('drop policy if exists "owner insert" on public.%I', t);
    execute format('drop policy if exists "owner update" on public.%I', t);
    execute format('drop policy if exists "owner delete" on public.%I', t);
    execute format('create policy "owner select" on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t);
    execute format('create policy "owner insert" on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t);
    execute format('create policy "owner update" on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
    execute format('create policy "owner delete" on public.%I for delete to authenticated using (owner_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
  end loop;
end $$;
-- the trigger function is only for triggers, not something the API should expose
revoke execute on function public.personal_care_touch() from public, anon, authenticated;

-- live updates between devices (ignore if already added)
do $$
declare t text;
begin
  foreach t in array array['personal_care_daily_items','personal_care_daily_logs','personal_care_grooming_jobs',
                           'personal_care_verruca_state','personal_care_verruca_logs','personal_care_checkups'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then null; end;
  end loop;
end $$;
