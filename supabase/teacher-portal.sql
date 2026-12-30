-- Apply after dashboard.sql. No changes to existing attendance or requests.
begin;

-- Teacher codes are the identity used in the timetable and attendance records.
create unique index if not exists one_active_teacher_profile on public.profiles(teacher_code)
 where active and (role='teacher' or 'teacher'=any(extra_roles)) and nullif(trim(teacher_code),'') is not null;

create or replace function public.timetable_teachers()
returns table(code text, name text) language sql stable security invoker set search_path=public,pg_temp as $$
 select distinct on (teacher_code) teacher_code,coalesce(teacher_name,'')
 from timetable_classes c
 where has_role('admin') and nullif(trim(teacher_code),'') is not null
 and exists (select from timetable_sets t where t.effective_from=c.effective_from::text and t.status='ready')
 order by teacher_code, (nullif(teacher_name,'') is not null) desc,effective_from desc,teacher_name
$$;

create or replace function public.my_absences()
returns table(id uuid, missed_date text, slot text, subject text, section text, room text, makeup_status text)
language sql stable security definer set search_path=public,pg_temp as $$
 select c.id,c.date,c.slot,coalesce(nullif(c.subject_name,''),c.subject_code,''),coalesce(c.section,''),coalesce(c.room,''),c.makeup_status
 from class_records c join profiles p on p.teacher_code=c.teacher_code
 where p.id=auth.uid() and p.active and has_role('teacher')
 and nullif(trim(p.teacher_code),'') is not null and c.status='Absent'
 order by c.date desc,c.slot,c.id
$$;
revoke all on function public.timetable_teachers(),public.my_absences() from public,anon;
grant execute on function public.timetable_teachers(),public.my_absences() to authenticated;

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

 select display_name, teacher_code into new.teacher_name,new.teacher_code from profiles
 where id=auth.uid() and public.has_role('teacher');
 if nullif(trim(new.teacher_code),'') is null then raise exception 'Teacher code required'; end if;
 new.teacher_user_id:=auth.uid();
 if new.source_record_id is not null then
   select coalesce(nullif(c.subject_name,''),c.subject_code), c.section, c.date::date
   into new.subject_name,new.section,new.original_class_date
   from class_records c where c.id=new.source_record_id and c.teacher_code=new.teacher_code
     and c.status='Absent' and coalesce(c.makeup_status,'') not in ('Completed','Cancelled') for update;
   if not found then raise exception 'This missed class is unavailable. Refresh your absences.'; end if;
 end if;
 return new;
end $$;

create unique index if not exists one_open_makeup_per_absence on public.makeup_requests(source_record_id)
 where source_record_id is not null and status in ('pending','approved','completed');

create or replace function public.verify_missed_period() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.source_record_id is not null and new.status in ('pending','approved') then
   perform 1 from class_records where id=new.source_record_id and status='Absent'
    and teacher_code=new.teacher_code and coalesce(makeup_status,'') not in ('Completed','Cancelled') for update;
   if not found then raise exception 'The original absence has changed. Refresh before booking.'; end if;
   select c.slot into new.original_slot from class_records c where c.id=new.source_record_id;
 else
   new.original_slot:=case when tg_op='UPDATE' then old.original_slot else null end;
 end if;
 return new;
end $$;
alter table public.makeup_requests add column if not exists original_slot text;
drop trigger if exists verify_missed_period on public.makeup_requests;
create trigger verify_missed_period before insert or update on public.makeup_requests
 for each row execute function public.verify_missed_period();
commit;
