-- Retired daily items are hidden from the checklist but kept with their original title and history.
alter table public.personal_care_daily_items add column if not exists retired_on date;

do $$
declare
  old_item public.personal_care_daily_items%rowtype;
begin
  select * into old_item from public.personal_care_daily_items
  where id = '8734186d-6d54-4046-ad53-986e3e66af1d' and owner_id = 'aecc629d-c5e3-4549-b902-be668c44c780'
  for update;
  if not found then raise exception 'Original eating and exercise check not found'; end if;
  if old_item.retired_on is null then
    insert into public.personal_care_daily_items (id, owner_id, period, title, note, sort_order) values
      ('ce6eddbf-da2f-5e5e-8aea-95da283df1c8', old_item.owner_id, 'evening', 'End-of-day eating check', 'WFH & office days (~30 sec, personal only, Y/N or brief note): Eaten properly = lunch + a proper evening meal (not just snacks/skipped).', 36),
      ('32bea369-2b41-5537-a271-c5896edf3fab', old_item.owner_id, 'evening', 'End-of-day exercise check', 'WFH & office days (~30 sec, personal only, Y/N or brief note): Exercise slot = gym session or longer dog walk done, or still planned and protected.', 37);
    update public.personal_care_daily_items
      set retired_on = (now() at time zone 'Europe/Dublin')::date
      where id = old_item.id and owner_id = old_item.owner_id;
  end if;
end $$;

notify pgrst, 'reload schema';
