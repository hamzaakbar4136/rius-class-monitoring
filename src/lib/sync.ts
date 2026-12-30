import { db, type ClassRecord, type SyncOutboxItem, type TimetableSet } from "./db";
import { getSupabase } from "./supabase";

export async function queueClassRecord(record: ClassRecord, ownerId: string, attendanceOnly = false) {
  const now = new Date().toISOString();
  const pending: ClassRecord = { ...record, syncState: "pending", syncUpdatedAt: now };
  await db.transaction("rw", db.classRecords, db.syncOutbox, async () => {
    await db.classRecords.put(pending);
    await db.syncOutbox.put({
      ownerId,
      attendanceOnly,
      id: `classRecord:${ownerId}:${record.id}`,
      entity: "classRecord",
      entityId: record.id,
      operation: "upsert",
      payload: pending,
      createdAt: now,
      attempts: 0,
      lastAttemptAt: null,
      error: null,
    });
  });
}

export async function submitAttendance(records: ClassRecord[], owner: string) {
  await db.transaction("rw", db.drafts, db.classRecords, db.syncOutbox, async () => {
    for (const record of records) {
      const id = owner + ":" + record.id;
      const draft = await db.drafts.get(id);
      if (!draft || draft.record.updatedAt !== record.updatedAt)
        throw Error("The draft changed in another tab. Reload before submitting.");
      await queueClassRecord(record, owner, true);
      await db.drafts.delete(id);
    }
  });
}
export async function queueTimetableSet(set: TimetableSet) {
  const now = new Date().toISOString();
  const pending: TimetableSet = { ...set, syncState: "pending", syncUpdatedAt: now };
  await db.timetableSets.put(pending);
  await db.syncOutbox.put({
    id: `timetableSet:${set.id}`,
    entity: "timetableSet",
    entityId: set.id,
    operation: "upsert",
    payload: pending,
    createdAt: now,
    attempts: 0,
    lastAttemptAt: null,
    error: null,
  });
}

export async function getSyncSummary() {
  const owner = (await getSupabase()?.auth.getSession())?.data.session?.user.id;
  const waiting = await db.syncOutbox.filter((item) => !item.ownerId || item.ownerId === owner).toArray();
  return { pending: waiting.length, synced: !waiting.length, error: waiting.find((i) => i.error)?.error };
}

export async function markOutboxSynced(item: SyncOutboxItem) {
  await db.syncOutbox.delete(item.id);
}

let running: ReturnType<typeof flushQueue> | undefined;
export function syncNow() {
  if (!running)
    running = flushQueue().finally(() => {
      running = undefined;
    });
  return running;
}
async function flushQueue() {
  const supabase = getSupabase();
  if (!supabase) {
    return { synced: 0, pending: await db.syncOutbox.count(), mode: "offline" as const };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return { synced: 0, pending: await db.syncOutbox.count(), mode: "login-required" as const };
  }

  const items = await db.syncOutbox.orderBy("createdAt").toArray();
  let synced = 0;

  for (const item of items) {
    if (item.ownerId && item.ownerId !== sessionData.session.user.id) continue;
    try {
      if (item.entity === "classRecord") {
        const record = item.payload as ClassRecord;
        const remoteResult = await supabase
          .from("class_records")
          .select("updated_at")
          .eq("id", record.id)
          .maybeSingle();

        if (remoteResult.error) throw remoteResult.error;
        if (remoteResult.data?.updated_at) {
          const remoteTime = new Date(remoteResult.data.updated_at).getTime();
          const localTime = new Date(record.updatedAt).getTime();
          if (remoteTime > localTime) {
            await db.classRecords.update(record.id, {
              syncState: "conflict",
              syncUpdatedAt: new Date().toISOString(),
            });
            await db.syncOutbox.update(item.id, {
              attempts: item.attempts + 1,
              lastAttemptAt: new Date().toISOString(),
              error: "Conflict: remote record is newer",
            });
            continue;
          }
        }

        const result = await supabase.from("class_records").upsert({
          id: record.id,
          date: record.date,
          slot: record.slot,
          subject_name: record.subjectName,
          subject_code: record.subjectCode,
          teacher_code: record.teacherCode,
          teacher_name: record.teacherName,
          department: record.department,
          programme: record.programme,
          section: record.section,
          room: record.room,
          lecture_type: record.lectureType,
          status: record.status,
          reason: record.reason,
          remarks: record.remarks,
          late_time: record.lateTime,
          ...(item.attendanceOnly
            ? {}
            : {
                makeup_date: record.makeupDate || null,
                makeup_time: record.makeupTime || null,
                makeup_room: record.makeupRoom || null,
                makeup_status: record.makeupStatus || null,
              }),
          reported_by: record.reportedBy,
          updated_at: record.updatedAt,
        });
        if (result.error) throw result.error;

        await db.transaction("rw", db.classRecords, db.syncOutbox, async () => {
          const latest = await db.syncOutbox.get(item.id);
          if ((latest?.payload as ClassRecord)?.updatedAt !== record.updatedAt) return;
          await db.classRecords.update(record.id, {
            syncState: "synced",
            syncUpdatedAt: new Date().toISOString(),
          });
          await markOutboxSynced(item);
        });
        synced += 1;
      }

      if (item.entity === "timetableSet") {
        const set = item.payload as TimetableSet;
        const result = await supabase.from("timetable_sets").upsert({
          id: set.id,
          effective_from: set.effectiveFrom,
          programme_file: set.programmeFile,
          teacher_file: set.teacherFile,
          room_file: set.roomFile,
          programme_pages: set.programmePages,
          teacher_pages: set.teacherPages,
          room_pages: set.roomPages,
          created_at: set.createdAt,
          status: set.status,
          updated_at: set.syncUpdatedAt || set.createdAt,
        });
        if (result.error) throw result.error;

        await db.timetableSets.update(set.id, { syncState: "synced", syncUpdatedAt: new Date().toISOString() });
        await markOutboxSynced(item);
        synced += 1;
      }
    } catch (error) {
      await db.syncOutbox.update(item.id, {
        attempts: item.attempts + 1,
        lastAttemptAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Sync failed. Retry online.",
      });
    }
  }

  return { synced, pending: await db.syncOutbox.count(), mode: "online" as const };
}
