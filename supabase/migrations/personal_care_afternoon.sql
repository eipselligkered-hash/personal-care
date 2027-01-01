-- Allow afternoon items and move Derek's mid-afternoon exercise glance there.
-- Daily logs are keyed by (owner_id, item_id, log_date) and have no period, so history is unchanged.
alter table public.personal_care_daily_items drop constraint if exists personal_care_daily_items_period_check;
alter table public.personal_care_daily_items add constraint personal_care_daily_items_period_check
  check (period in ('morning','afternoon','evening'));

update public.personal_care_daily_items
set period = 'afternoon', sort_order = 10
where id = '5ac73961-8f02-4564-91b5-bc069df1d1fc'
  and owner_id = 'aecc629d-c5e3-4549-b902-be668c44c780';

notify pgrst, 'reload schema';
