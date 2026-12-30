import { offset } from "./academic";
import type { ClassRecord, TimetableClass } from "./db";
import { getSupabase } from "./supabase";

type CloudClassRecord = {
  id: string;
  date: string;
  slot: string;
  subject_name: string | null;
  subject_code: string | null;
  teacher_code: string | null;
  teacher_name: string | null;
  department: string | null;
  programme: string | null;
  section: string | null;
  room: string | null;
  lecture_type: "Lecture" | "Lab" | null;
  status: ClassRecord["status"] | null;
  reason: string | null;
  remarks: string | null;
  late_time: string | null;
  makeup_date: string | null;
  makeup_time: string | null;
  makeup_room: string | null;
  makeup_status: ClassRecord["makeupStatus"] | null;
  reported_by: string | null;
  updated_at: string;
};

type CloudTimetableClass = {
  id: string;
  effective_from: string;
  day_of_week: number;
  slot: string;
  subject_code: string;
  subject_name: string;
  teacher_code: string;
  teacher_name: string;
  department: string;
  programme: string;
  section: string;
  room: string;
  lecture_type: "Lecture" | "Lab";
  source_page: number;
  confidence: "high" | "review";
};

export function requireSupabase() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase is not configured for this deployment.");
  return supabase;
}

function classRecordFromCloud(row: CloudClassRecord): ClassRecord {
  return {
    id: row.id,
    date: row.date,
    slot: row.slot,
    subjectName: row.subject_name || "",
    subjectCode: row.subject_code || "",
    teacherCode: row.teacher_code || "",
    teacherName: row.teacher_name || "",
    department: row.department || "",
    programme: row.programme || "",
    section: row.section || "",
    room: row.room || "",
    lectureType: row.lecture_type || "Lecture",
    status: row.status || "Unchecked",
    reason: row.reason || "",
    remarks: row.remarks || "",
    lateTime: row.late_time || "",
    makeupDate: row.makeup_date || undefined,
    makeupTime: row.makeup_time || undefined,
    makeupRoom: row.makeup_room || undefined,
    makeupStatus: row.makeup_status || undefined,
    reportedBy: row.reported_by || "",
    updatedAt: row.updated_at,
    syncState: "synced",
    syncUpdatedAt: row.updated_at,
  };
}

export async function fetchClassRecords(date?: string, end?: string): Promise<ClassRecord[]> {
  const supabase = requireSupabase();
  const rows: CloudClassRecord[] = [];
  for (let offset = 0; ; offset += 1000) {
    let query = supabase.from("class_records").select("*");
    if (date) query = end ? query.gte("date", date).lte("date", end) : query.eq("date", date);
    const { data, error } = await query
      .order("date", { ascending: false })
      .order("id")
      .range(offset, offset + 999);
    if (error) throw error;
    const page = (data || []) as CloudClassRecord[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows.map(classRecordFromCloud);
}

export function fromTimetable(row: CloudTimetableClass): TimetableClass {
  return {
    id: row.id,
    effectiveFrom: row.effective_from,
    dayOfWeek: row.day_of_week,
    slot: row.slot,
    subjectCode: row.subject_code,
    subjectName: row.subject_name,
    teacherCode: row.teacher_code,
    teacherName: row.teacher_name,
    department: row.department,
    programme: row.programme,
    section: row.section,
    room: row.room,
    lectureType: row.lecture_type,
    sourcePage: row.source_page,
    confidence: row.confidence,
  };
}

export async function stableClassRecordId(date: string, item: TimetableClass) {
  const identity = [date, item.slot, item.room, item.section, item.subjectCode, item.teacherCode]
    .join("|")
    .toLowerCase();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity)));
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function uploadTimetableClasses(classes: TimetableClass[]) {
  const supabase = requireSupabase();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) throw new Error("Sign in as an administrator to publish the timetable.");
  if (classes.length === 0) throw new Error("No timetable classes were detected to publish.");

  const effectiveFrom = classes[0].effectiveFrom;
  if (classes.some((item) => item.effectiveFrom !== effectiveFrom)) {
    throw new Error("A timetable upload must contain one effective-from date.");
  }

  const { error } = await supabase.rpc("publish_schedule", {
    p_effective_from: effectiveFrom,
    p_classes: classes.map((item) => ({
      id: item.id,
      effective_from: item.effectiveFrom,
      day_of_week: item.dayOfWeek,
      slot: item.slot,
      subject_code: item.subjectCode,
      subject_name: item.subjectName,
      teacher_code: item.teacherCode,
      teacher_name: item.teacherName,
      department: item.department,
      programme: item.programme,
      section: item.section,
      room: item.room,
      lecture_type: item.lectureType,
      source_page: item.sourcePage,
      confidence: item.confidence,
    })),
  });
  if (error) throw Error(error.message);
}

export async function publishedDates(end: string) {
  const { data, error } = await requireSupabase()
    .from("timetable_sets")
    .select("effective_from")
    .eq("status", "ready")
    .lte("effective_from", end)
    .order("effective_from", { ascending: false });
  if (error) throw new Error(error.message);
  return [...new Set((data || []).map((row) => String(row.effective_from)))];
}
export async function weekRows(date: string) {
  const rows: TimetableClass[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await requireSupabase()
      .from("timetable_classes")
      .select("*")
      .eq("effective_from", date)
      .order("id")
      .range(start, start + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data || []).map(fromTimetable));
    if (!data || data.length < 500) return rows;
  }
}
export async function schedule(start: string, end: string) {
  const dates = await publishedDates(end);
  const weeks = new Map<string, TimetableClass[]>();
  const { data, error } = await requireSupabase().rpc("makeup_schedule", { from_day: start, to_day: end });
  if (error) throw new Error(error.message);
  const rows: (TimetableClass & { date: string })[] = [];
  for (let date = start; date <= end; date = offset(date, 1)) {
    const day = new Date(date + "T12:00:00Z").getUTCDay();
    const version = dates.find((v) => v <= date);
    if (version) {
      if (!weeks.has(version)) weeks.set(version, await weekRows(version));
      for (const item of weeks.get(version)!) if (item.dayOfWeek === day) rows.push({ ...item, date });
    }
    for (const m of data || [])
      if (m.day === date) {
        const source = weeks
          .get(version || "")
          ?.find((t) => t.section === m.section && t.teacherCode === m.teacher_code);
        rows.push({
          id: m.id,
          date,
          effectiveFrom: date,
          dayOfWeek: day,
          slot: m.slot,
          subjectCode: "MU-" + m.id.slice(0, 8),
          subjectName: m.subject_name,
          teacherName: m.teacher_name,
          teacherCode: m.teacher_code,
          room: m.room,
          section: m.section,
          department: source?.department || "",
          programme: source?.programme || m.section,
          lectureType: "Lecture",
          sourcePage: 0,
          confidence: "high",
        });
      }
  }
  return rows;
}
export function fetchTimetableClassesForDate(date: string) {
  return schedule(date, date);
}
