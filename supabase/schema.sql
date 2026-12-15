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

alter table public.class_records enable row level security;
alter table public.timetable_sets enable row level security;

create policy "signed in users read class records"
on public.class_records for select to authenticated using (true);

create policy "signed in users write class records"
on public.class_records for insert to authenticated with check (true);

create policy "signed in users update class records"
on public.class_records for update to authenticated using (true) with check (true);

create policy "signed in users read timetable sets"
on public.timetable_sets for select to authenticated using (true);

create policy "admins write timetable sets"
on public.timetable_sets for insert to authenticated
with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create policy "admins update timetable sets"
on public.timetable_sets for update to authenticated
using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
