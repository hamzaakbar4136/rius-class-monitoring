import { weekRows } from "./cloud";
import { interval } from "./academic";
import { getSupabase } from "./supabase";

export type MakeupRequestStatus = "pending" | "approved" | "completed" | "rejected";

export type MakeupRequest = {
  id: string;
  sourceId: string | null;
  originalSlot: string | null;
  teacherUserId: string;
  teacherName: string;
  teacherCode: string;
  subjectName: string;
  section: string;
  originalClassDate: string;
  requestedDate: string;
  requestedSlot: string;
  preferredRoom: string | null;
  approvedRoom: string | null;
  reason: string;
  status: MakeupRequestStatus;
  adminNote: string;
  reviewedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

type CloudMakeupRequest = {
  id: string;
  source_record_id: string | null;
  original_slot: string | null;
  teacher_user_id: string;
  teacher_name: string;
  teacher_code: string;
  subject_name: string;
  section: string;
  original_class_date: string;
  requested_date: string;
  requested_slot: string;
  preferred_room: string | null;
  approved_room: string | null;
  reason: string;
  status: MakeupRequestStatus;
  admin_note: string;
  reviewed_by: string | null;
  created_at: string;
  reviewed_at: string | null;
};

function requireSupabase() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase is not configured for this deployment.");
  return supabase;
}

function fromCloud(row: CloudMakeupRequest): MakeupRequest {
  return {
    id: row.id,
    sourceId: row.source_record_id,
    originalSlot: row.original_slot,
    teacherUserId: row.teacher_user_id,
    teacherName: row.teacher_name,
    teacherCode: row.teacher_code,
    subjectName: row.subject_name,
    section: row.section,
    originalClassDate: row.original_class_date,
    requestedDate: row.requested_date,
    requestedSlot: row.requested_slot,
    preferredRoom: row.preferred_room,
    approvedRoom: row.approved_room,
    reason: row.reason,
    status: row.status,
    adminNote: row.admin_note,
    reviewedBy: row.reviewed_by,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
  };
}

export type Absence = {
  id: string;
  missed_date: string;
  slot: string;
  subject: string;
  section: string;
  room: string;
  makeup_status: string | null;
};
export async function fetchMyAbsences() {
  const rows: Absence[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await requireSupabase()
      .rpc("my_absences")
      .range(start, start + 499);
    if (error) throw Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < 500) return rows;
  }
}
export async function fetchMakeupRequests(owner?: string) {
  const requests: MakeupRequest[] = [];
  for (let start = 0; ; start += 500) {
    let query = requireSupabase().from("makeup_requests").select("*");
    if (owner) query = query.eq("teacher_user_id", owner);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, start + 499);
    if (error) throw Error(error.message);
    requests.push(...(data || []).map(fromCloud));
    if (!data || data.length < 500) return requests;
  }
}

export async function submitMakeupRequest(request: {
  sourceId?: string;
  subjectName: string;
  section: string;
  originalClassDate: string;
  requestedDate: string;
  requestedSlot: string;
  preferredRoom: string;
  reason: string;
}) {
  const { data, error } = await requireSupabase()
    .from("makeup_requests")
    .insert({
      source_record_id: request.sourceId || null,
      subject_name: request.subjectName.trim(),
      section: request.section.trim(),
      original_class_date: request.originalClassDate,
      requested_date: request.requestedDate,
      requested_slot: request.requestedSlot,
      preferred_room: request.preferredRoom,
      reason: request.reason.trim(),
    })
    .select("*")
    .single();
  if (error) throw Error(error.code === "23505" ? "A request already exists for this class." : error.message);
  return fromCloud(data as CloudMakeupRequest);
}

export async function reviewMakeupRequest(
  id: string,
  reviewerId: string,
  decision: "approved" | "rejected",
  approvedRoom: string | null,
  adminNote: string,
) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("makeup_requests")
    .update({
      status: decision,
      approved_room: decision === "approved" ? approvedRoom : null,
      admin_note: adminNote.trim(),
      reviewed_by: reviewerId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "pending")
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return fromCloud(data as CloudMakeupRequest);
}

function normalizeSlot(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s*(?:to|-)\s*/g, "-");
}

export async function getAvailableRooms(date: string, slot: string) {
  const supabase = requireSupabase();
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const { data: timetableSet, error: setError } = await supabase
    .from("timetable_sets")
    .select("effective_from")
    .eq("status", "ready")
    .lte("effective_from", date)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (setError) throw setError;
  if (!timetableSet) throw new Error("No published timetable is available for this date.");

  const schedule = await weekRows(timetableSet.effective_from);
  const span = interval(slot);
  const rooms = new Set(schedule.map((item) => item.room.trim()).filter(Boolean));
  if (rooms.size === 0) throw new Error("No room catalogue is available for this timetable date.");
  const occupiedByClasses = new Set(
    schedule
      .filter(
        (item) =>
          item.dayOfWeek === weekday &&
          (() => {
            const range = interval(item.slot);
            return range && span
              ? range[0] < span[1] && range[1] > span[0]
              : normalizeSlot(item.slot) === normalizeSlot(slot);
          })(),
      )
      .map((item) => item.room.trim().toLowerCase())
      .filter(Boolean),
  );

  const { data: approved, error: approvedError } = await supabase.rpc("approved_makeup_rooms", {
    p_date: date,
    p_slot: slot,
  });
  if (approvedError) throw approvedError;
  const occupied = new Set(
    ((approved || []) as Array<{ room: string }>).map((item) => item.room.trim().toLowerCase()),
  );
  return Array.from(rooms)
    .filter((room) => !occupiedByClasses.has(room.toLowerCase()) && !occupied.has(room.toLowerCase()))
    .sort();
}
