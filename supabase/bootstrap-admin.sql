-- Create the first administrator in Supabase Auth, then replace this email and run the query.
insert into public.profiles (id, display_name, email, role, active)
select
  id,
  coalesce(raw_user_meta_data ->> 'display_name', split_part(email, '@', 1)),
  lower(email),
  'admin',
  true
from auth.users
where lower(email) = lower('REPLACE_WITH_ADMIN_EMAIL')
on conflict (id) do update
set role = 'admin', active = true;
