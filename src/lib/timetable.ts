import * as pdfjs from "pdfjs-dist";
import type { TimetableClass } from "./db";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

const slots = ["8:30-9:30", "9:30-10:30", "10:30-11:30", "11:30-12:30", "12:30-13:30", "14:00-15:00", "15:00-16:00"];
const sectionPattern = /FA\d{2}-[A-Z0-9&]+(?:-[A-Z])?/g;
const roomPattern = /\b(?:[A-Z]-)?[A-Z]?\d{2,4}(?:-[A-Z]?\d{1,4})?\b/g;

function nearestSlot(y: number, timeItems: Array<{ y: number; text: string }>) {
  let result = "";
  let distance = Number.MAX_SAFE_INTEGER;
  for (const item of timeItems) {
    const itemDistance = Math.abs(item.y - y);
    if (itemDistance < distance) {
      distance = itemDistance;
      result = item.text;
    }
  }
  return distance < 220 ? result : "";
}

function dayFromText(text: string) {
  const normalized = text.toLowerCase();
  if (normalized.includes("monday") || normalized === "mon") return 1;
  if (normalized.includes("tuesday") || normalized === "tue") return 2;
  if (normalized.includes("wednesday") || normalized === "wed") return 3;
  if (normalized.includes("thursday") || normalized === "thu") return 4;
  if (normalized.includes("friday") || normalized === "fri") return 5;
  return 0;
}

export async function parseProgrammePdf(file: File, effectiveFrom: string) {
  const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const classes: TimetableClass[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const items = content.items
      .filter((item): item is Extract<((typeof content.items)[number]), { str: string }> => "str" in item)
      .map((item) => ({
        text: item.str.trim(),
        x: item.transform[4],
        y: item.transform[5],
      }))
      .filter((item) => item.text);

    const timeItems = items
      .map((item) => {
        const match = item.text.match(/\b(?:8:30|9:30|10:30|11:30|12:30|14:00|15:00)\s*-\s*(?:9:30|10:30|11:30|12:30|13:30|15:00|16:00)\b/);
        return match ? { y: item.y, text: match[0].replace(/\s/g, "") } : null;
      })
      .filter((item): item is { y: number; text: string } => Boolean(item));

    const yGroups = new Map<number, typeof items>();
    for (const item of items) {
      const y = [...yGroups.keys()].find((key) => Math.abs(key - item.y) <= 5);
      const key = y ?? item.y;
      yGroups.set(key, [...(yGroups.get(key) || []), item]);
    }

    let currentDay = 0;
    for (const [y, lineItems] of [...yGroups.entries()].sort((a, b) => b[0] - a[0])) {
      const ordered = lineItems.sort((a, b) => a.x - b.x);
      const lineText = ordered.map((item) => item.text).join(" ").replace(/\s+/g, " ").trim();

      const day = dayFromText(lineText);
      if (day) currentDay = day;

      const sections = Array.from(lineText.matchAll(sectionPattern), (match) => match[0]);
      if (!sections.length) continue;

      const rooms = Array.from(lineText.matchAll(roomPattern), (match) => match[0]);
      const room = rooms.find((value) => /(?:^G\d|^B\d|^F[- ]?\d|^A\d)/.test(value)) || rooms[0] || "";
      const slot = nearestSlot(y, timeItems) || slots.find((value) => lineText.includes(value)) || "";

      const tokens = lineText.split(/\s+/);
      const subjectCode = tokens.find((token) => /^[A-Z][A-Z0-9&]{1,7}$/.test(token) && !sectionPattern.test(token) && !roomPattern.test(token)) || "";
      const teacherCode = tokens.find((token) => /^[A-Za-z]{5,12}$/.test(token) && !/^The|^Week|^Monday|^Tuesday|^Wednesday|^Thursday|^Friday/.test(token)) || "";

      for (const section of sections) {
        classes.push({
          id: crypto.randomUUID(),
          effectiveFrom,
          dayOfWeek: currentDay,
          slot,
          subjectCode,
          subjectName: lineText,
          teacherCode,
          teacherName: "",
          department: "Computing",
          programme: section,
          section,
          room,
          lectureType: /lab/i.test(lineText) ? "Lab" : "Lecture",
          sourcePage: pageNumber,
          confidence: slot && room && subjectCode ? "high" : "review",
        });
      }
    }
  }

  return classes;
}
