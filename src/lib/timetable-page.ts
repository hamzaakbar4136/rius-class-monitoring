import type { TimetableClass } from "./db";

type Piece = { text: string; x: number; y: number; width: number; height?: number };
export type GridEdge = { x: number; bottom: number; top: number };
const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const dayPattern =
  /\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
const timePattern = /\b([01]?\d|2[0-3]):([0-5]\d)\s*[-–—−]\s*([01]?\d|2[0-3]):([0-5]\d)\b/;
const sectionPattern = /\b(?:FA|SP)\d{2}-[A-Z0-9&]+(?:-[A-Z]\d*)?\b/gi;
const roomPattern = /\b(?:[A-Z]-)?[A-Z]-?\d{1,4}(?:-[A-Z]?\d{1,4})?\b|\b\d{2,4}\b/;
const center = (p: Piece) => p.x + p.width / 2;

function lines(items: Piece[]) {
  const rows: Piece[][] = [];
  for (const p of [...items].sort((a, b) => b.y - a.y)) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0].y - p.y) <= 2) last.push(p);
    else rows.push([p]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

// PDF.js can emit the start time, separator and end time separately.
function joinTimes(row: Piece[]) {
  const result: Piece[] = [];
  for (let i = 0; i < row.length; i++) {
    const first = row[i];
    if (/^\d{1,2}:\d\d\s*[-–—−]?$/.test(first.text)) {
      const end = i + (/\d$/.test(first.text) ? 2 : 1);
      const text = row
        .slice(i, end + 1)
        .map((p) => p.text)
        .join("");
      if (row[end] && timePattern.test(text)) {
        result.push({ ...first, text, width: row[end].x + row[end].width - first.x });
        i = end;
        continue;
      }
    }
    result.push(first);
  }
  return result;
}

function nearest(p: Piece, anchors: Piece[], horizontal: boolean) {
  const distance = (q: Piece) => Math.abs(horizontal ? center(q) - center(p) : q.y - p.y);
  return anchors.reduce((a, b) => (distance(a) <= distance(b) ? a : b));
}

export function parseTimetablePage(items: Piece[], effectiveFrom: string, sourcePage: number, edges?: GridEdge[]) {
  const asc = parseAsc(items, effectiveFrom, sourcePage, "class", edges);
  if (asc) return asc;
  const rows = lines(items).map(joinTimes);
  const parts = rows.flat();
  const dayHeaders = parts.filter((p) => dayPattern.exec(p.text)?.[0] === p.text);
  const times = parts.filter((p) => timePattern.exec(p.text)?.[0] === p.text);
  const across = (list: Piece[]) =>
    list.some((p) => Math.abs(p.y - list[0].y) <= 2 && Math.abs(center(p) - center(list[0])) > 10);
  const daysAcross = across(dayHeaders);
  const timesAcross = across(times);
  const classes: TimetableClass[] = [];
  const sections = [...new Set(parts.flatMap((p) => p.text.match(sectionPattern) || []))];

  function add(text: string, day: string, time: string, fallback = "") {
    const match = time.match(timePattern);
    if (!day || !match) return;
    const slot = Number(match[1]) + ":" + match[2] + "-" + Number(match[3]) + ":" + match[4];
    const found = text.match(sectionPattern) || (fallback ? [fallback] : []);
    const clean = text
      .replace(sectionPattern, " ")
      .replace(timePattern, " ")
      .replace(dayPattern, " ")
      .replace(/\b(?:Room|Teacher|Section|Lecture)\b\s*:?/gi, " ")
      .trim();
    const room = clean.match(roomPattern)?.[0] || "";
    const tokens = clean
      .replace(room, " ")
      .split(/[\s,;|()]+/)
      .filter(Boolean);
    const subjectCode = tokens.find((t) => /^[A-Z][A-Z0-9&-]{1,11}$/.test(t) && t !== "LAB") || "";
    const teacherCode = tokens.find((t) => /^[A-Z][a-z]+[A-Z][a-zA-Z]+$/.test(t)) || "";
    const title = tokens.filter((t) => t !== teacherCode && t !== subjectCode).join(" ");
    if (!subjectCode && !teacherCode && !room) return;
    for (const section of new Set(found)) {
      classes.push({
        id: crypto.randomUUID(),
        effectiveFrom,
        sourcePage,
        slot,
        dayOfWeek: days.indexOf(day.slice(0, 3).toLowerCase()),
        section,
        programme: section,
        department: "Computing",
        room,
        subjectCode,
        subjectName: title || subjectCode,
        teacherCode,
        teacherName: "",
        lectureType: /\blab\b/i.test(text) ? "Lab" : "Lecture",
        confidence: room && subjectCode && teacherCode ? "high" : "review",
      });
    }
  }

  if (dayHeaders.length && times.length && daysAcross !== timesAcross) {
    // Group by both axes before joining wrapped lines inside a cell.
    const cells = new Map<string, { day: Piece; time: Piece; words: string[] }>();
    const columns = daysAcross ? dayHeaders : times;
    const vertical = daysAcross ? times : dayHeaders;
    for (const p of parts) {
      if (dayHeaders.includes(p) || times.includes(p)) continue;
      if (p.y >= columns[0].y - 2 || center(p) <= center(vertical[0])) continue;
      const day = nearest(p, dayHeaders, daysAcross);
      const time = nearest(p, times, timesAcross);
      const key = dayHeaders.indexOf(day) + "-" + times.indexOf(time);
      const cell = cells.get(key) || { day, time, words: [] as string[] };
      cell.words.push(p.text);
      cells.set(key, cell);
    }
    for (const cell of cells.values()) {
      add(cell.words.join(" "), cell.day.text, cell.time.text, sections.length === 1 ? sections[0] : "");
    }
  } else {
    let day = "";
    let time = "";
    for (const row of rows) {
      const text = row.map((p) => p.text).join(" ");
      const nextDay = text.match(dayPattern)?.[0];
      if (nextDay) {
        day = nextDay;
        time = "";
      }
      time = text.match(timePattern)?.[0] || time;
      if (text.match(sectionPattern)) add(text, day, time);
    }
  }
  return classes;
}

export function parseAsc(
  items: Piece[],
  effectiveFrom: string,
  sourcePage: number,
  view: "class" | "teacher" | "room",
  edges: GridEdge[] = [],
) {
  const times = items.filter((p) => timePattern.test(p.text)).sort((a, b) => a.x - b.x);
  if (times.length < 2) return null;
  const title = items.find((p) => p.y > times[0].y && (p.height || 0) > 25);
  const headers = items
    .filter((p) => /^(Mo|Tu|We|Th|Fr)$/.test(p.text) && (p.height || 0) > 25)
    .sort((a, b) => b.y - a.y);
  if (!title || headers.length !== 5) return null;
  const pitch = center(times[1]) - center(times[0]);
  const rowHeight = headers[0].y - headers[1].y;
  const index = (x: number) => Math.max(0, Math.min(times.length - 1, Math.round((x - center(times[0])) / pitch)));
  // Snap ruling lines to period boundaries. A divider may stop midway
  // through the day when several groups share a row.
  const boundaries = [
    center(times[0]) - pitch / 2,
    ...times.slice(1).map((time, i) => (center(times[i]) + center(time)) / 2),
    center(times[times.length - 1]) + pitch / 2,
  ];
  const dividers = edges
    .map((edge) => ({
      ...edge,
      column: boundaries.findIndex((x) => Math.abs(x - edge.x) < pitch * 0.15),
    }))
    .filter((edge) => edge.column >= 0);
  function cell(piece: Piece) {
    const y = piece.y + (piece.height || 0) * 0.35;
    const x = center(piece);
    let first = -1,
      after = times.length + 1;
    for (const edge of dividers) {
      if (y < edge.bottom || y > edge.top) continue;
      if (edge.x < x) first = Math.max(first, edge.column);
      else after = Math.min(after, edge.column);
    }
    if (first < 0 || after > times.length || first >= after) return;
    return { first, last: after - 1 };
  }
  // aSc emits each large central label before the small corner labels.
  const cards: { main: Piece[]; corners: Piece[] }[] = [];
  for (const p of items) {
    if (p.y >= times[0].y || p.y < headers[4].y - rowHeight / 2 || p.x < center(times[0]) - pitch / 2 || !p.height)
      continue;
    const last = cards[cards.length - 1];
    if (p.height > 12) {
      const previous = last && cell(last.main[0]);
      const current = cell(p);
      if (
        !last ||
        last.corners.length ||
        Math.abs(last.main[last.main.length - 1].y - p.y) > rowHeight / 2 ||
        (previous && current && previous.first !== current.first)
      )
        cards.push({ main: [p], corners: [] });
      else last.main.push(p);
    } else if (last && !/^\d+$/.test(p.text)) last.corners.push(p);
  }
  const records: TimetableClass[] = [];
  for (const { main, corners } of cards) {
    const primary = main.map((p) => p.text).join("");
    const section = view === "class" ? title.text : primary;
    const subjectCode = view === "class" ? primary : corners[0]?.text || "";
    const secondary = corners
      .slice(1)
      .map((p) => p.text)
      .join(" ");
    const room = view === "room" ? title.text : secondary;
    const teacherCode = view === "class" ? corners[0]?.text || "" : view === "room" ? secondary : "";
    const teacherName = view === "teacher" ? title.text.replace(/^Teacher\s+/, "") : "";
    const dayOfWeek = headers.indexOf(nearest({ ...main[0], y: main[0].y - 5 }, headers, false)) + 1;
    // Fall back to corner labels for PDFs without usable grid lines.
    const span = cell(main[0]);
    const mid = center(main[0]);
    const right = view === "class" ? corners[0] : corners[1];
    const left = view === "class" ? corners[1] : corners[0];
    const end = right ? right.x + right.width : left ? 2 * mid - left.x : mid;
    const start = left ? left.x : 2 * mid - end;
    const lab = /lab|^BMS-I|^DLD$/i.test(room);
    for (let i = span?.first ?? index(start); i <= (span?.last ?? index(end)); i++) {
      records.push({
        id: crypto.randomUUID(),
        effectiveFrom,
        sourcePage,
        section,
        programme: section,
        department: /-BS(CS|SE|AI|IT)|-G&V/i.test(section) ? "Computing" : "",
        dayOfWeek,
        slot: times[i].text.replace(/\s/g, "").replace(/[–—−]/, "-"),
        subjectCode,
        subjectName: subjectCode,
        room,
        teacherCode,
        teacherName,
        lectureType: lab ? "Lab" : "Lecture",
        confidence: room && teacherCode ? "high" : "review",
      });
    }
  }
  return records;
}

export function verifyClasses(classes: TimetableClass[], teachers?: TimetableClass[], rooms?: TimetableClass[]) {
  const key = (r: TimetableClass) => [r.dayOfWeek, r.slot, r.subjectCode].join("|").replace(/\s/g, "");
  return classes.map((row) => {
    const matches = (other: TimetableClass) =>
      row.dayOfWeek === other.dayOfWeek &&
      row.slot === other.slot &&
      key(row) === key(other) &&
      other.section.includes(row.section);
    const names = new Set(teachers?.filter((t) => t.room === row.room && matches(t)).map((t) => t.teacherName));
    const teacherName = names.size === 1 ? [...names][0] : "";
    const confirmed =
      (!teachers || teacherName) && (!rooms || rooms.some((r) => r.teacherCode === row.teacherCode && matches(r)));
    return { ...row, teacherName, confidence: confirmed ? row.confidence : ("review" as const) };
  });
}
