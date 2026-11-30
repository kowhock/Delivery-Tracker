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
