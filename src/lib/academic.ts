import type { TimetableClass, ClassRecord } from "./db";
export const standardSlots = [
  "8:30-9:30",
  "9:30-10:30",
  "10:30-11:30",
  "11:30-12:30",
  "12:30-13:30",
  "14:00-15:00",
  "15:00-16:00",
];
export function campusDate(d = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Karachi" }).format(d);
}
export function offset(date: string, n: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function minutes(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}
export function interval(slot: string) {
  const [a, b] = slot.split(/\s*(?:-|–|—|to)\s*/i);
  if (![a, b].every((v) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(v))) return null;
  const start = minutes(a),
    end = minutes(b);
  return end > start ? [start, end] : null;
}
export function currentSlot(slots: string[], now = new Date()) {
  const time = minutes(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }).format(now),
  );
  return slots.find((s) => {
    const t = interval(s);
    return t && t[0] <= time && time < t[1];
  });
}
export function locationFor(room: string) {
  const match = room
    .trim()
    .toUpperCase()
    .match(/^([A-Z])[- ]?(\d+)$/);
  if (!match) return { building: room ? "Labs & other" : "Unassigned", floor: "" };
  const digits = match[2];
  return { building: match[1], floor: digits.length >= 3 ? "Floor " + digits.slice(0, -2) : "" };
}
export function key(row: Pick<ClassRecord, "slot" | "room" | "section" | "subjectCode" | "teacherCode">) {
  return [row.slot, row.room, row.section, row.subjectCode, row.teacherCode]
    .map((v) => v.trim().toLowerCase())
    .join("|");
}
export function conflicts(rows: TimetableClass[]) {
  const issues = new Map<string, string[]>();
  function flag(id: string, reason: string) {
    issues.set(id, [...new Set([...(issues.get(id) || []), reason])]);
  }
  const groups = new Map<string, TimetableClass[]>();
  for (const row of rows) {
    const span = interval(row.slot);
    if (!span) flag(row.id, "Invalid time");
    if (!row.section.trim() || !(row.subjectCode || row.subjectName).trim())
      flag(row.id, "Missing course or section");
    if (!row.room || !row.teacherCode || row.confidence === "review") flag(row.id, "Review details");
    if (!span) continue;
    for (const field of ["room", "teacherCode", "section"] as const) {
      const value = row[field].replace(/\s/g, "").toLowerCase();
      if (!value) continue;
      const group = [row.dayOfWeek, field, value].join("|");
      const prior = groups.get(group) || [];
      for (const p of prior) {
        const other = interval(p.slot)!;
        if (span[1] <= other[0] || other[1] <= span[0]) continue;
        if (
          row.section !== p.section &&
          row.teacherCode === p.teacherCode &&
          row.room === p.room &&
          row.subjectCode === p.subjectCode &&
          row.slot === p.slot
        )
          continue;
        const reason =
          key(row) === key(p)
            ? "Duplicate"
            : field === "teacherCode"
              ? "Teacher clash"
              : field === "room"
                ? "Room clash"
                : "Section clash";
        flag(row.id, reason);
        flag(p.id, reason);
      }
      prior.push(row);
      groups.set(group, prior);
    }
  }
  return issues;
}
export function counts(rows: Pick<ClassRecord, "status">[]) {
  const result = { Present: 0, Absent: 0, Late: 0, Unchecked: 0 };
  for (const row of rows) result[row.status]++;
  return {
    ...result,
    total: rows.length,
    completion: rows.length ? Math.round((100 * (rows.length - result.Unchecked)) / rows.length) : 0,
  };
}
export function groupBy<T>(rows: T[], by: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const name = by(row) || "Unassigned";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(row);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
}
