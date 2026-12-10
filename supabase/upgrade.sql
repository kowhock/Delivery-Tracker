-- =====================================================================
-- KH Delivery — database changes not yet applied
--
-- schema.sql is the database as it is now. To change it:
--   1. write the change below (use "if not exists" etc. so it is safe to run twice)
--   2. run this file in Supabase → SQL Editor
--   3. make the same change in schema.sql, then empty this file again
--
-- Changes before 2026-11-24 are in git history (git log -p supabase/upgrade.sql).
-- =====================================================================

-- 2026-11-25: Drivers read branch_settings too, so a driver of a branch with points off sees no points in
-- the driver app (no commission bar, no ⭐ on DOs; lib/branches.ts driverSeesPoints). It only holds branch
-- codes and the on/off switch. Read only — changing it stays admin-only. No data changes.
drop policy if exists "drivers read" on public.branch_settings;
create policy "drivers read" on public.branch_settings for select to authenticated using (true);

-- 2026-11-27: Franchises GLG (AED_GLGBM) and Wei Chong (AED_WCHM).
-- Anyone whose profiles.branch includes a franchise branch (its admin, dispatchers) is kept to their own
-- branches in the database, not just on screen: they read and change only their branches' DOs, SOs,
-- lorries, drivers, trip forms and points switch, and their admin edits only their branch's users.
-- DOs: only those their own branch delivers. Franchises never hand a DO over or get one handed to them.
-- Everyone else (HQ admins and dispatchers, the AutoCount sync, drivers) keeps exactly today's access.
-- profiles.branch "ALL" (or empty) = every branch. Both franchises start with points off.
-- No business data is changed (only two new branch_settings rows). Safe to run twice.

-- The franchise branch codes: keep in step with `franchise: true` in lib/branches.ts.
create or replace function public.franchise_branches() returns text[]
language sql immutable set search_path = '' as $$ select array['GLG', 'WC'] $$;

-- "KS, ms" → {KS,MS}; "ALL" and blanks drop out (same as userBranches in lib/branches.ts).
create or replace function public.branch_list(v text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(upper(trim(x))), '{}') from unnest(string_to_array(coalesce(v, ''), ',')) x
  where trim(x) <> '' and upper(trim(x)) <> 'ALL'
$$;

-- The branches the logged-in user is kept to in the database: their branches when one is a franchise
-- (staff only), else null = no database limit.
create or replace function public.my_locked_branches() returns text[]
language sql stable security definer set search_path = '' as $$
  select case when b && public.franchise_branches() then b end
  from (select public.branch_list(p.branch) b from public.profiles p
        where p.id = auth.uid() and p.role in ('admin', 'dispatcher')) s
$$;

-- Profiles: you, and (franchise staff) only the people of your branches.
drop policy if exists "read own or staff" on public.profiles;
create policy "read own or staff" on public.profiles for select using (
  id = (select auth.uid()) or ((select public.is_staff()) and (
    (select public.my_locked_branches()) is null or public.branch_list(branch) && (select public.my_locked_branches()))));
-- A franchise admin edits only users of their own branches, and can't move anyone (themselves included) out of them.
drop policy if exists "admin edits profiles" on public.profiles;
create policy "admin edits profiles" on public.profiles for update
  using ((select public.my_role()) = 'admin' and ((select public.my_locked_branches()) is null or (
    cardinality(public.branch_list(branch)) > 0 and public.branch_list(branch) <@ (select public.my_locked_branches()))))
  with check ((select public.my_role()) = 'admin' and ((select public.my_locked_branches()) is null or (
    cardinality(public.branch_list(branch)) > 0 and public.branch_list(branch) <@ (select public.my_locked_branches()))));

-- DOs: only the ones their own branches deliver (`branch`). Franchises deliver their own DOs only — they
-- never hand a DO over or get one handed to them (isFranchise in lib/branches.ts) — so who sold it
-- (sales_branch) or a hand-over (helper_branch) never shows them another branch's DO.
drop policy if exists "staff all" on public.delivery_orders;
create policy "staff all" on public.delivery_orders for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null
    or branch = any((select public.my_locked_branches())::text[])))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null
    or branch = any((select public.my_locked_branches())::text[])));

-- Can the logged-in franchise user see this DO / SO / lorry / person? Checked with security definer functions
-- (they read the row directly), so policies don't loop into each other: drivers' "attempted DOs" policy on
-- delivery_orders reads delivery_attempts, which would otherwise read delivery_orders back.
create or replace function public.can_see_do(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_locked_branches() is null or exists (select 1 from public.delivery_orders d where d.id = p_id
    and d.branch = any(public.my_locked_branches()))
$$;
-- SOs: their branches' own, or SOs on a DO they can see (same as the SO page / popup).
create or replace function public.can_see_so(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_locked_branches() is null
    or exists (select 1 from public.sales_orders s where s.id = p_id and s.branch = any(public.my_locked_branches()))
    or exists (select 1 from public.do_sales_orders l where l.so_id = p_id and public.can_see_do(l.do_id))
$$;
-- Lorries: their branches' own and ones borrowed to them (HQ's shared trailers stay HQ's).
create or replace function public.can_see_lorry(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_locked_branches() is null or exists (select 1 from public.lorries l where l.id = p_id
    and (l.branch = any(public.my_locked_branches()) or l.borrow_branch = any(public.my_locked_branches())))
$$;
-- People: those of their branches.
create or replace function public.can_see_profile(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_locked_branches() is null or exists (select 1 from public.profiles p where p.id = p_id
    and public.branch_list(p.branch) && public.my_locked_branches())
$$;

-- Rows hanging off a DO / SO / lorry / driver: only those of ones they can see.
drop policy if exists "staff all" on public.do_items;
create policy "staff all" on public.do_items for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)));
drop policy if exists "staff all" on public.do_sales_orders;
create policy "staff all" on public.do_sales_orders for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)));
drop policy if exists "staff all" on public.do_outstanding;
create policy "staff all" on public.do_outstanding for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)));
drop policy if exists "staff all" on public.delivery_attempts;
create policy "staff all" on public.delivery_attempts for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id)));
drop policy if exists "staff all" on public.sales_orders;
create policy "staff all" on public.sales_orders for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_so(id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or branch = any((select public.my_locked_branches())::text[])));
drop policy if exists "staff all" on public.so_items;
create policy "staff all" on public.so_items for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_so(so_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_so(so_id)));
-- History: of DOs / SOs they can see.
drop policy if exists "staff all" on public.status_events;
create policy "staff all" on public.status_events for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id) or public.can_see_so(so_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_do(do_id) or public.can_see_so(so_id)));
drop policy if exists "staff all" on public.lorries;
create policy "staff all" on public.lorries for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_lorry(id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or branch = any((select public.my_locked_branches())::text[]) or borrow_branch = any((select public.my_locked_branches())::text[])));
drop policy if exists "staff all" on public.lorry_events;
create policy "staff all" on public.lorry_events for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_lorry(lorry_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_lorry(lorry_id)));
-- Trip form: their own drivers' rows.
drop policy if exists "staff all" on public.trip_form_notes;
create policy "staff all" on public.trip_form_notes for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_profile(driver_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_profile(driver_id)));

-- Points per branch: a franchise admin switches only their own branches.
drop policy if exists "admin write" on public.branch_settings;
create policy "admin write" on public.branch_settings for all
  using ((select public.my_role()) = 'admin' and ((select public.my_locked_branches()) is null or branch = any((select public.my_locked_branches())::text[])))
  with check ((select public.my_role()) = 'admin' and ((select public.my_locked_branches()) is null or branch = any((select public.my_locked_branches())::text[])));

-- Both franchises start with points off (switch on in Admin access → Points per branch). Existing rows are left alone.
insert into public.branch_settings (branch, points_off) values ('GLG', true), ('WC', true) on conflict (branch) do nothing;

-- 2026-12-02: Pengerang daily trip form (lib/pengerang-trip.ts).
-- 1) The AutoCount Debtor Code on each DO ("P01"), printed in the form's DEBTOR column. The sync fills it in;
--    DOs already saved get it on their next sync (backfill: npm run autocount:sync -- --days 30 --book PR).
alter table public.delivery_orders add column if not exists debtor_code text;

-- 2) Pengerang times each trip, not each DO: OUT when the lorry leaves the branch, BACK when it arrives back,
--    with the lorry's mileage (KM) keyed in by the driver before BACK. All DOs of the trip share them.
--    One row per driver, day (the DOs' delivery_date) and trip_no. No business data is changed. Safe to run twice.
create table if not exists public.trip_runs (
  driver_id  uuid not null references public.profiles on delete cascade,
  date       date not null,
  trip_no    int not null check (trip_no > 0),
  out_at     timestamptz,
  back_at    timestamptz,
  km         int check (km between 0 and 99999999),
  updated_at timestamptz not null default now(),
  primary key (driver_id, date, trip_no)
);
alter table public.trip_runs enable row level security;
grant select, insert, update, delete on public.trip_runs to authenticated;
-- Office: like trip_form_notes (franchise staff only their own drivers). Drivers: only their own trips.
drop policy if exists "staff all" on public.trip_runs;
create policy "staff all" on public.trip_runs for all
  using ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_profile(driver_id)))
  with check ((select public.is_staff()) and ((select public.my_locked_branches()) is null or public.can_see_profile(driver_id)));
drop policy if exists "driver own trips" on public.trip_runs;
create policy "driver own trips" on public.trip_runs for all
  using (driver_id = (select auth.uid())) with check (driver_id = (select auth.uid()));

-- 2026-12-02 (2): Pengerang summary trip form (lib/pengerang-summary.ts). Safe to run twice.
-- Money from AutoCount, before tax: the DO's SubTotal and each line's SubTotal (the sync fills them in;
-- DOs already saved get them on their next sync). The office's cost per DO, keyed in on the summary form
-- (the sync never touches it).
alter table public.delivery_orders add column if not exists subtotal numeric(14, 2);
alter table public.delivery_orders add column if not exists cost numeric(14, 2) check (cost >= 0);
alter table public.do_items add column if not exists amount numeric(14, 2);
-- The lorry each trip went out with (the driver's lorry when the trip started), so meter readings chain per lorry.
alter table public.trip_runs add column if not exists lorry_id uuid references public.lorries on delete set null;
create or replace function public.stamp_trip_lorry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.lorry_id is null then
    new.lorry_id := (select l.id from public.lorries l where l.driver_id = new.driver_id);
  end if;
  return new;
end $$;
drop trigger if exists stamp_trip_lorry on public.trip_runs;
create trigger stamp_trip_lorry before insert on public.trip_runs for each row execute function public.stamp_trip_lorry();
-- Trips recorded before this: the driver's lorry now.
update public.trip_runs r set lorry_id = l.id from public.lorries l where r.lorry_id is null and l.driver_id = r.driver_id;
create index if not exists trip_runs_lorry_idx on public.trip_runs (lorry_id, back_at);

-- 2026-12-08: A failed trip keeps the driver's points after its DO is cancelled (CN in AutoCount, "Mark
-- cancelled", a voided special DO) — the driver still made the trip (lib/attempts.ts attemptEarns). On "Mark
-- cancelled" staff with points access may take those points away instead: lost_on_cancel = true.
-- RUN THIS BEFORE DEPLOYING THE APP (the app reads lost_on_cancel). Safe to run twice.
alter table public.delivery_attempts add column if not exists lost_on_cancel boolean not null default false;
-- Past records unchanged: failed trips on DOs already cancelled earned nothing, so they keep earning nothing.
-- (Only once: a second run finds the column already there and changes nothing.)
do $$
begin
  if not exists (select 1 from public.delivery_attempts where lost_on_cancel) then
    update public.delivery_attempts a set lost_on_cancel = true
    from public.delivery_orders d
    where d.id = a.do_id and d.cancelled;
  end if;
end $$;

-- 2026-12-09: Deliveries list, badge counts and dashboard filter "branch = X or helper_branch = X". With no index
-- on helper_branch Postgres reads the whole delivery_orders table for every one of them (slow counts, and on
-- 2026-12-09 03:19 UTC the connection pool ran out: 504s). Adds an index only; no data changes.
-- Building it pauses saves to delivery_orders for a moment (reads carry on): run it at a quiet time. Safe to run twice.
-- ("create index concurrently" avoids the pause, but the SQL Editor runs queries in a transaction, where it fails
-- with 25001 — it only works on its own in a new, empty query.)
create index if not exists delivery_orders_helper_branch_idx on public.delivery_orders (helper_branch, delivery_date);

-- 2026-12-09: The AutoCount sync links SOs ↔ DOs only for the DOs it just saved, instead of every DO and SO
-- ever imported after every save. Adds a function only; no data changes. Safe to run twice.
-- Run this BEFORE copying the new sync script to the office PC (until then the script falls back to the full pass).
-- The same, only for these DOs and their SOs: what one sync run saved. The full one above went through
-- every DO and SO ever imported after every save (slower every day; 2026-12-09 504s); the sync now runs
-- that only as a nightly safety net (scripts/autocount-sync.ts, lib/autocount-rows.ts fullLinkPassDue).
create or replace function public.sync_autocount_links_for(p_do_ids uuid[]) returns void
language sql security invoker set search_path = '' as $$
  update public.do_sales_orders l set so_id = s.id
  from public.sales_orders s
  where l.do_id = any(p_do_ids) and upper(s.so_no) = upper(l.so_no) and l.so_id is distinct from s.id;

  with agg as (
    select l.do_id,
      (array_agg(s.id order by s.so_no) filter (where s.id is not null))[1] as so_id,
      string_agg(distinct nullif(trim(s.remarks), ''), ' / ') as remarks,
      (array_agg(nullif(trim(s.phone), '') order by s.so_no) filter (where nullif(trim(s.phone), '') is not null))[1] as phone
    from public.do_sales_orders l
    left join public.sales_orders s on s.id = l.so_id
    where l.do_id = any(p_do_ids)
    group by l.do_id
  )
  update public.delivery_orders d set
    so_id = agg.so_id,
    remarks = agg.remarks,
    contact_phone = coalesce(agg.phone, d.contact_phone)
  from agg
  where d.id = agg.do_id
    and (d.so_id is distinct from agg.so_id
      or d.remarks is distinct from agg.remarks
      or d.contact_phone is distinct from coalesce(agg.phone, d.contact_phone));

  with st as (
    select s.id,
      case when exists (
        select 1 from public.do_sales_orders l
        join public.delivery_orders d on d.id = l.do_id
        where l.so_id = s.id and not d.cancelled
      ) then 'fulfilled'::public.so_status else 'open'::public.so_status end as status
    from public.sales_orders s
    where s.status <> 'cancelled'
      and s.id in (select l.so_id from public.do_sales_orders l where l.do_id = any(p_do_ids))
  )
  update public.sales_orders s set status = st.status
  from st
  where s.id = st.id and s.status <> st.status;
$$;

-- 2026-12-09: Work history page (/history, admins): every DO / lorry action on one Malaysia day. Without an
-- index on created_at, finding one day's events reads the whole status_events table each time. Plain
-- "create index" (no CONCURRENTLY: the SQL Editor runs in a transaction); status_events is only written in
-- small bursts, so the short write pause while it builds is harmless. No data changes.
create index if not exists status_events_created_idx on public.status_events (created_at);
create index if not exists lorry_events_created_idx on public.lorry_events (created_at);
