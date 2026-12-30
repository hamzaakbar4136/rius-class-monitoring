-- Run once after schema.sql. Safe to rerun.
begin;
alter table public.profiles add column if not exists extra_roles text[] not null default '{}' check (extra_roles <@ array['teacher','monitor']);
alter table public.profiles add column if not exists building text not null default '';
alter table public.profiles add column if not exists department text not null default '';
create or replace function public.has_role(wanted text) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select from profiles where id=auth.uid() and active and (role=wanted or wanted=any(extra_roles)));
$$;
revoke all on function public.has_role(text) from public;
grant execute on function public.has_role(text) to authenticated;
alter table makeup_requests add column if not exists source_record_id uuid references class_records(id);
create unique index if not exists makeup_source_once on makeup_requests(source_record_id) where status in ('approved','completed');
create or replace function public.set_makeup_teacher_identity() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.has_role('admin') and new.status='approved' and new.source_record_id is not null then
   select c.teacher_code,coalesce(nullif(c.teacher_name,''),c.teacher_code),c.section,c.date::date,coalesce(nullif(c.subject_name,''),c.subject_code)
   into new.teacher_code,new.teacher_name,new.section,new.original_class_date,new.subject_name
   from class_records c where c.id=new.source_record_id and c.status='Absent' for update;
   if not found or nullif(trim(new.teacher_code),'') is null then raise exception 'An absence with a teacher code is required'; end if;
   select id into new.teacher_user_id from profiles where teacher_code=new.teacher_code and active and (role='teacher' or 'teacher'=any(extra_roles)) order by created_at limit 1;
   if new.teacher_user_id is null then raise exception 'Assign this teacher code to a teacher account before booking'; end if;
   new.reviewed_by:=auth.uid();
   new.reviewed_at:=now();
   return new;
 end if;
 new.source_record_id:=null;
 select display_name, teacher_code into new.teacher_name,new.teacher_code from profiles
 where id=auth.uid() and public.has_role('teacher');
 if nullif(trim(new.teacher_code),'') is null then raise exception 'Teacher code required'; end if;
 new.teacher_user_id:=auth.uid();
 return new;
end $$;
alter policy "teachers submit makeup requests" on makeup_requests with check
 ((has_role('teacher') and teacher_user_id=auth.uid() and status='pending' and approved_room is null and reviewed_by is null)
 or (has_role('admin') and status='approved' and source_record_id is not null and reviewed_by=auth.uid()));
create or replace function public.reflect_booking() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.source_record_id is not null and new.status in ('approved','completed') then
 update class_records set makeup_date=new.requested_date::text,makeup_time=split_part(new.requested_slot,'-',1),makeup_room=new.approved_room,
 makeup_status=case when new.status='completed' then 'Completed' else 'Pending' end,updated_at=now()
 where id=new.source_record_id;
 end if;
 return null;
end $$;
drop trigger if exists link_absence on makeup_requests;
create trigger link_absence after insert or update on makeup_requests for each row execute function public.reflect_booking();
alter policy "teachers and admins read makeup requests" on makeup_requests using
 (has_role('admin') or (has_role('teacher') and teacher_user_id=auth.uid()));
alter policy "monitors read class records" on class_records using (has_role('admin') or has_role('monitor'));
alter policy "monitors insert class records" on class_records with check (has_role('admin') or has_role('monitor'));
alter policy "monitors update class records" on class_records using (has_role('admin') or has_role('monitor')) with check (has_role('admin') or has_role('monitor'));
alter table makeup_requests drop constraint if exists makeup_requests_status_check;
alter table makeup_requests add constraint makeup_requests_status_check check(status in ('pending','approved','completed','rejected'));
create table if not exists public.activity_log(
 id bigint generated always as identity primary key, happened_at timestamptz not null default now(),
 actor text not null, action text not null, entity text not null, details text not null);
create table if not exists public.schedule_versions(
 id uuid primary key default gen_random_uuid(), saved_at timestamptz not null default now(),
 effective_from date not null, entries jsonb not null, author text not null);
alter table activity_log enable row level security;
alter table schedule_versions enable row level security;
revoke all on activity_log,schedule_versions from public,anon,authenticated;
grant insert on activity_log to service_role;
grant usage on sequence activity_log_id_seq to service_role;
alter table makeup_requests drop constraint if exists makeup_requests_teacher_user_id_fkey;
alter table makeup_requests add constraint makeup_requests_teacher_user_id_fkey foreign key(teacher_user_id) references auth.users(id) on delete restrict;
grant select on activity_log,schedule_versions to authenticated;
drop policy if exists admin_log on activity_log;
create policy admin_log on activity_log for select to authenticated using (has_role('admin'));
drop policy if exists admin_versions on schedule_versions;
create policy admin_versions on schedule_versions for select to authenticated using (has_role('admin'));
create or replace function public.log_change() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb:=coalesce(to_jsonb(new),to_jsonb(old)); who text;
begin
 select email into who from profiles where id=auth.uid();
 insert into activity_log(actor,action,entity,details)
 values(coalesce(who,auth.uid()::text,'Account service'),tg_op,tg_table_name,
 concat_ws(' · ',r->>'email',r->>'role',r->>'active',r->>'department',r->>'building',r->>'date',r->>'requested_date',r->>'slot',r->>'section',r->>'subject_code',r->>'status',r->>'effective_from',r->>'id'));
 return null;
end $$;
do $$ declare t text; begin
 foreach t in array array['profiles','class_records','makeup_requests','timetable_sets'] loop
 execute format('drop trigger if exists log_row on public.%I',t);
 execute format('create trigger log_row after insert or update or delete on public.%I for each row execute function public.log_change()',t);
 end loop;
end $$;
create or replace function public.capture_schedule() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into schedule_versions(effective_from,entries,author)
 select effective_from,jsonb_agg(r),coalesce(auth.uid()::text,'Import') from added r group by effective_from;
 return null;
end $$;
drop trigger if exists snapshot_schedule on timetable_classes;
create trigger snapshot_schedule after insert on timetable_classes referencing new table as added for each statement execute function public.capture_schedule();
insert into schedule_versions(effective_from,entries,author)
 select effective_from,jsonb_agg(r),'Original' from timetable_classes r where not exists
 (select from schedule_versions s where s.effective_from=r.effective_from) group by effective_from;

create or replace function public.makeup_schedule(from_day date,to_day date)
returns table(id uuid,day date,slot text,subject_name text,teacher_code text,teacher_name text,section text,room text)
language sql stable security definer set search_path=public,pg_temp as $$
 select id,requested_date,requested_slot,subject_name,teacher_code,teacher_name,section,approved_room
 from makeup_requests where status in ('approved','completed') and requested_date between from_day and to_day
 and (has_role('admin') or has_role('monitor'))
$$;
revoke all on function public.makeup_schedule(date,date) from public;
grant execute on function public.makeup_schedule(date,date) to authenticated;

create or replace function public.slot_range(s text) returns int4range language sql immutable set search_path=public,pg_temp as $$
 select case when s ~ '^[0-9]{1,2}:[0-9]{2} *- *[0-9]{1,2}:[0-9]{2}$' then
 int4range((extract(epoch from split_part(s,'-',1)::time)/60)::int,(extract(epoch from split_part(s,'-',2)::time)/60)::int) end
$$;
create or replace function public.check_booking() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare span int4range:=slot_range(new.requested_slot);
begin
 if new.status not in ('approved','pending') then return new; end if;
 if span is null or isempty(span) then raise exception 'Invalid time slot'; end if;
 perform pg_advisory_xact_lock(new.requested_date-date '2000-01-01');
 if exists(
 select from timetable_classes c where c.effective_from=(select max(effective_from::date) from timetable_sets where status='ready' and effective_from::date<=new.requested_date)
 and day_of_week=extract(dow from new.requested_date) and slot_range(c.slot) && span
 and (lower(trim(c.teacher_code))=lower(trim(new.teacher_code)) or lower(trim(c.section))=lower(trim(new.section)) or lower(trim(c.room))=lower(trim(coalesce(new.approved_room,new.preferred_room))))
 ) or exists(
 select from makeup_requests m where m.id<>new.id and m.status in ('approved','completed') and m.requested_date=new.requested_date and slot_range(m.requested_slot) && span
 and (lower(trim(m.teacher_code))=lower(trim(new.teacher_code)) or lower(trim(m.section))=lower(trim(new.section)) or lower(trim(m.approved_room))=lower(trim(coalesce(new.approved_room,new.preferred_room))))
 ) then raise exception 'Teacher, section or room is occupied during this slot. Choose another time or room.'; end if;
 return new;
end $$;
drop trigger if exists validate_booking on makeup_requests;
create trigger validate_booking before insert or update on makeup_requests for each row execute function public.check_booking();
create or replace function public.approved_makeup_rooms(p_date date,p_slot text) returns table(room text)
language sql stable security definer set search_path=public,pg_temp as $$
 select approved_room from makeup_requests where requested_date=p_date and slot_range(requested_slot) && slot_range(p_slot) and status in ('approved','completed')
$$;
alter table timetable_classes drop constraint if exists timetable_classes_day_of_week_check;
alter table timetable_classes add constraint timetable_classes_day_of_week_check check(day_of_week between 0 and 6);
create or replace function public.publish_schedule(p_effective_from date,p_classes jsonb) returns void
language plpgsql set search_path=public,pg_temp as $publish$
begin
 if not has_role('admin') then raise exception 'Administrator required'; end if;
 perform pg_advisory_xact_lock(p_effective_from-date '2000-01-01');
 perform replace_timetable_classes(p_effective_from,p_classes);
 insert into timetable_sets(id,effective_from,created_at,status) values(gen_random_uuid(),p_effective_from::text,now(),'ready');
end $publish$;
revoke all on function public.publish_schedule(date,jsonb) from public;
grant execute on function public.publish_schedule(date,jsonb) to authenticated;
commit;
