create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  email text not null unique,
  role text not null check (role in ('admin', 'monitor', 'teacher')),
  teacher_code text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.class_records (
  id uuid primary key,
  date text not null,
  slot text not null,
  subject_name text,
  subject_code text,
  teacher_code text,
  teacher_name text,
  department text,
  programme text,
  section text,
  room text,
  lecture_type text,
  status text,
  reason text,
  remarks text,
  late_time text,
  makeup_date text,
  makeup_time text,
  makeup_room text,
  makeup_status text,
  reported_by text,
  updated_at timestamptz not null default now()
);

create table if not exists public.timetable_sets (
  id uuid primary key,
  effective_from text not null,
  programme_file text,
  teacher_file text,
  room_file text,
  programme_pages integer,
  teacher_pages integer,
  room_pages integer,
  created_at timestamptz not null,
  status text,
  updated_at timestamptz not null default now()
);

alter table public.class_records add column if not exists makeup_date text;
alter table public.class_records add column if not exists makeup_time text;
alter table public.class_records add column if not exists makeup_room text;
alter table public.class_records add column if not exists makeup_status text;

create table if not exists public.timetable_classes (
  id uuid primary key,
  effective_from date not null,
  day_of_week integer not null check (day_of_week between 0 and 5),
  slot text not null,
  subject_code text not null default '',
  subject_name text not null default '',
  teacher_code text not null default '',
  teacher_name text not null default '',
  department text not null default '',
  programme text not null default '',
  section text not null default '',
  room text not null default '',
  lecture_type text not null default 'Lecture',
  source_page integer not null default 0,
  confidence text not null default 'review'
);

create table if not exists public.makeup_requests (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references auth.users (id) on delete cascade,
  teacher_name text not null,
  teacher_code text not null,
  subject_name text not null,
  section text not null,
  original_class_date date not null,
  requested_date date not null,
  requested_slot text not null,
  preferred_room text,
  approved_room text,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text not null default '',
  reviewed_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint approved_makeup_requires_room check (status <> 'approved' or approved_room is not null)
);

create index if not exists timetable_classes_effective_slot_idx
  on public.timetable_classes (effective_from, day_of_week, slot);
create index if not exists makeup_requests_schedule_idx
  on public.makeup_requests (requested_date, requested_slot, status);
create index if not exists makeup_requests_teacher_idx
  on public.makeup_requests (teacher_user_id, created_at desc);
create unique index if not exists makeup_requests_approved_room_unique_idx
  on public.makeup_requests (requested_date, requested_slot, approved_room)
  where status = 'approved' and approved_room is not null;

create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and active = true
$$;

create or replace function public.set_makeup_teacher_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select display_name, teacher_code
    into new.teacher_name, new.teacher_code
  from public.profiles
  where id = auth.uid()
    and role = 'teacher'
    and active = true;

  if new.teacher_name is null or new.teacher_code is null then
    raise exception 'An active teacher profile is required to submit a makeup request';
  end if;

  new.teacher_user_id := auth.uid();
  return new;
end;
$$;

drop trigger if exists set_makeup_teacher_identity_trigger on public.makeup_requests;
create trigger set_makeup_teacher_identity_trigger
before insert on public.makeup_requests
for each row execute function public.set_makeup_teacher_identity();

create or replace function public.approved_makeup_rooms(p_date date, p_slot text)
returns table (room text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select approved_room
  from public.makeup_requests
  where requested_date = p_date
    and requested_slot = p_slot
    and status = 'approved'
    and approved_room is not null
$$;

create or replace function public.replace_timetable_classes(p_effective_from date, p_classes jsonb)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if public.current_app_role() is distinct from 'admin' then
    raise exception 'Only administrators can replace timetable classes';
  end if;
  if jsonb_typeof(p_classes) is distinct from 'array' then
    raise exception 'Timetable classes must be supplied as a JSON array';
  end if;
  if jsonb_array_length(p_classes) = 0 then
    raise exception 'At least one timetable class is required';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_classes) as item(effective_from date)
    where item.effective_from is distinct from p_effective_from
  ) then
    raise exception 'All timetable classes must have the same effective-from date';
  end if;

  delete from public.timetable_classes
  where effective_from = p_effective_from;

  insert into public.timetable_classes (
    id, effective_from, day_of_week, slot, subject_code, subject_name,
    teacher_code, teacher_name, department, programme, section, room,
    lecture_type, source_page, confidence
  )
  select
    item.id, item.effective_from, item.day_of_week, item.slot, item.subject_code,
    item.subject_name, item.teacher_code, item.teacher_name, item.department,
    item.programme, item.section, item.room, item.lecture_type,
    item.source_page, item.confidence
  from jsonb_to_recordset(p_classes) as item(
    id uuid,
    effective_from date,
    day_of_week integer,
    slot text,
    subject_code text,
    subject_name text,
    teacher_code text,
    teacher_name text,
    department text,
    programme text,
    section text,
    room text,
    lecture_type text,
    source_page integer,
    confidence text
  );
end;
$$;

revoke all on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated;
revoke all on function public.set_makeup_teacher_identity() from public, anon, authenticated;
revoke all on function public.approved_makeup_rooms(date, text) from public, anon;
grant execute on function public.approved_makeup_rooms(date, text) to authenticated;
revoke all on function public.replace_timetable_classes(date, jsonb) from public, anon;
grant execute on function public.replace_timetable_classes(date, jsonb) to authenticated;

alter table public.profiles enable row level security;
alter table public.class_records enable row level security;
alter table public.timetable_sets enable row level security;
alter table public.timetable_classes enable row level security;
alter table public.makeup_requests enable row level security;

drop policy if exists "signed in users read class records" on public.class_records;
drop policy if exists "signed in users write class records" on public.class_records;
drop policy if exists "signed in users update class records" on public.class_records;
drop policy if exists "signed in users read timetable sets" on public.timetable_sets;
drop policy if exists "admins write timetable sets" on public.timetable_sets;
drop policy if exists "admins update timetable sets" on public.timetable_sets;
drop policy if exists "profiles visible to owner and admins" on public.profiles;
drop policy if exists "admins update profiles" on public.profiles;
drop policy if exists "monitors read class records" on public.class_records;
drop policy if exists "monitors write class records" on public.class_records;
drop policy if exists "monitors insert class records" on public.class_records;
drop policy if exists "monitors update class records" on public.class_records;
drop policy if exists "admins delete class records" on public.class_records;
drop policy if exists "authenticated read timetable sets" on public.timetable_sets;
drop policy if exists "admins write timetable sets" on public.timetable_sets;
drop policy if exists "authenticated read timetable classes" on public.timetable_classes;
drop policy if exists "admins write timetable classes" on public.timetable_classes;
drop policy if exists "teachers submit makeup requests" on public.makeup_requests;
drop policy if exists "teachers and admins read makeup requests" on public.makeup_requests;
drop policy if exists "admins review makeup requests" on public.makeup_requests;

revoke all on public.profiles, public.class_records, public.timetable_sets, public.timetable_classes, public.makeup_requests from anon;
grant select, update on public.profiles to authenticated;
-- The server checks the admin profile and inserts the new user's profile.
grant select, insert on public.profiles to service_role;
grant select, insert, update, delete on public.class_records to authenticated;
grant select, insert, update, delete on public.timetable_sets to authenticated;
grant select, insert, update, delete on public.timetable_classes to authenticated;
grant select, insert, update on public.makeup_requests to authenticated;

create policy "profiles visible to owner and admins"
on public.profiles for select to authenticated
using (id = auth.uid() or public.current_app_role() = 'admin');

create policy "admins update profiles"
on public.profiles for update to authenticated
using (public.current_app_role() = 'admin')
with check (public.current_app_role() = 'admin');

create policy "monitors read class records"
on public.class_records for select to authenticated
using (public.current_app_role() in ('admin', 'monitor'));

create policy "monitors insert class records"
on public.class_records for insert to authenticated
with check (public.current_app_role() in ('admin', 'monitor'));

create policy "monitors update class records"
on public.class_records for update to authenticated
using (public.current_app_role() in ('admin', 'monitor'))
with check (public.current_app_role() in ('admin', 'monitor'));

create policy "admins delete class records"
on public.class_records for delete to authenticated
using (public.current_app_role() = 'admin');

create policy "authenticated read timetable sets"
on public.timetable_sets for select to authenticated
using (public.current_app_role() in ('admin', 'monitor', 'teacher'));

create policy "admins write timetable sets"
on public.timetable_sets for all to authenticated
using (public.current_app_role() = 'admin')
with check (public.current_app_role() = 'admin');

create policy "authenticated read timetable classes"
on public.timetable_classes for select to authenticated
using (public.current_app_role() in ('admin', 'monitor', 'teacher'));

create policy "admins write timetable classes"
on public.timetable_classes for all to authenticated
using (public.current_app_role() = 'admin')
with check (public.current_app_role() = 'admin');

create policy "teachers submit makeup requests"
on public.makeup_requests for insert to authenticated
with check (
  public.current_app_role() = 'teacher'
  and teacher_user_id = auth.uid()
  and status = 'pending'
  and approved_room is null
);

create policy "teachers and admins read makeup requests"
on public.makeup_requests for select to authenticated
using (
  public.current_app_role() = 'admin'
  or (public.current_app_role() = 'teacher' and teacher_user_id = auth.uid())
);

create policy "admins review makeup requests"
on public.makeup_requests for update to authenticated
using (public.current_app_role() = 'admin')
with check (public.current_app_role() = 'admin');
