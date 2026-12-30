import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { PGlite } = createRequire(
  new URL("../.rius-tools/fixture.cjs", import.meta.url),
)("@electric-sql/pglite");
import fs from "fs";
const db = new PGlite();
try {
  await db.exec(
    "create role anon; create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;",
  );
  for (const name of ["schema", "dashboard", "dashboard"])
    await db.exec(fs.readFileSync("supabase/" + name + ".sql", "utf8"));
  await db.exec(
    "insert into auth.users values(auth.uid());insert into profiles(id,display_name,email,role,extra_roles,teacher_code) values(auth.uid(),'Test','test@example.org','admin','{teacher}','A');set role authenticated;",
  );
  await db.exec(
    "reset role;grant usage on schema auth to authenticated;set role authenticated;",
  );
  const item = {
    id: "00000000-0000-0000-0000-000000000002",
    effective_from: "2026-12-28",
    day_of_week: 1,
    slot: "8:30-9:30",
    subject_code: "CS",
    subject_name: "Theory",
    teacher_code: "A",
    teacher_name: "Test",
    department: "Computing",
    programme: "SE",
    section: "SE-A",
    room: "B1",
    lecture_type: "Lecture",
    source_page: 1,
    confidence: "high",
  };
  await db.query("select publish_schedule($1,$2)", [
    item.effective_from,
    JSON.stringify([item]),
  ]);
  const insert =
    "insert into makeup_requests(subject_name,section,original_class_date,requested_date,requested_slot,preferred_room,reason) values('Theory','SE-A','2026-12-21','2026-12-28',$1,'B2','Test')";
  try {
    await db.query(insert, ["9:00-10:00"]);
    throw Error("overlap not blocked");
  } catch (e) {
    if (!e.message.includes("occupied")) throw e;
  }
  await db.query(insert, ["10:30-11:30"]);
  await db.exec(
    "update makeup_requests set status='approved',approved_room='B2'",
  );
  await db.exec(
    "insert into class_records(id,date,slot,subject_code,teacher_code,section,status) values(auth.uid(),'2026-12-21','8:30-9:30','CS','A','SE-A','Absent'); insert into makeup_requests(source_record_id,status,requested_date,requested_slot,approved_room,reason) values(auth.uid(),'approved','2026-12-28','11:30-12:30','B1','Test')",
  );
  assert.equal(
    (await db.query("select * from makeup_schedule('2026-12-28','2026-12-28')"))
      .rows.length,
    2,
  );
  assert.equal(
    (await db.query("select count(*) from schedule_versions")).rows[0].count,
    1,
  );
  await db.query("select publish_schedule($1,$2)", [
    item.effective_from,
    JSON.stringify([{ ...item, room: "B3" }]),
  ]);
  assert.equal(
    (await db.query("select count(*) from schedule_versions")).rows[0].count,
    2,
  );
  assert.ok(
    (await db.query("select count(*) from activity_log")).rows[0].count > 0,
  );
  await db.exec(
    "update makeup_requests set status='completed';update profiles set role='teacher',extra_roles='{}'",
  );
  if ((await db.query("select count(*) from activity_log")).rows[0].count !== 0)
    throw Error("log exposed");
  assert.equal(
    (await db.query("select count(*) from class_records")).rows[0].count,
    0,
  );
  await assert.rejects(
    db.query("select publish_schedule($1,$2)", [
      item.effective_from,
      JSON.stringify([item]),
    ]),
    /Administrator/,
  );
  console.log("Dashboard migration, roles, history and makeup checks passed");
} finally {
  await db.close();
}
