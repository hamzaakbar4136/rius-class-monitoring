"use client";

import PageHeader from "@/app/PageHeader";

import { useEffect, useMemo, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import * as XLSX from "xlsx";
import { Check, Download, FileSpreadsheet, FileText, Upload } from "lucide-react";
import { db, type ExtractedBox, type TimetableImport, type TimetableSet } from "@/lib/db";
import { queueTimetableSet, syncNow } from "@/lib/sync";
import { getAppSession, homePathForRole } from "@/lib/auth";
import { verifyClasses } from "@/lib/timetable-page";
import { parseTimetablePdf } from "@/lib/timetable";
import type { TimetableClass } from "@/lib/db";
import { uploadTimetableClasses } from "@/lib/cloud";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

const perspectives = [
  { key: "programme", label: "Programme / class timetable", description: "Student and programme perspective" },
  { key: "teacher", label: "Teacher timetable", description: "Resource person perspective" },
  { key: "room", label: "Room timetable", description: "Classroom and free-room perspective" },
] as const;

type PerspectiveKey = typeof perspectives[number]["key"];

type SelectedFiles = Record<PerspectiveKey, File | null>;

const structuredColumns = [
  "Day", "Slot", "Subject Code", "Subject Name", "Teacher Code", "Teacher Name",
  "Department", "Programme", "Section", "Room", "Lecture Type",
];

function structuredValue(row: Record<string, unknown>, names: string[]) {
  const normalizedNames = names.map((name) => name.toLowerCase().trim());
  const match = Object.entries(row).find(([key]) => normalizedNames.includes(key.toLowerCase().trim()));
  return match?.[1] == null ? "" : String(match[1]).trim();
}

function dayNumber(value: string) {
  const normalized = value.toLowerCase();
  if (/^1$|mon/.test(normalized)) return 1;
  if (/^2$|tue/.test(normalized)) return 2;
  if (/^3$|wed/.test(normalized)) return 3;
  if (/^4$|thu/.test(normalized)) return 4;
  if (/^5$|fri/.test(normalized)) return 5;
  return 0;
}

export default function AdminTimetablePage() {
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [files, setFiles] = useState<SelectedFiles>({ programme: null, teacher: null, room: null });
  const [pageCounts, setPageCounts] = useState<Record<PerspectiveKey, number>>({ programme: 0, teacher: 0, room: 0 });
  const [previewText, setPreviewText] = useState<Record<PerspectiveKey, string[]>>({ programme: [], teacher: [], room: [] });
  const [format, setFormat] = useState<"pdf" | "sheet">("pdf");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [detectedClasses, setDetectedClasses] = useState(0);
  const [parsed, setParsed] = useState<Partial<Record<PerspectiveKey, TimetableClass[]>>>({});
  const previewClasses = useMemo(() => parsed.programme && verifyClasses(parsed.programme, parsed.teacher, parsed.room), [parsed]);
  const [history, setHistory] = useState<TimetableSet[]>([]);
  const [structuredFileName, setStructuredFileName] = useState("");
  const [structuredCount, setStructuredCount] = useState(0);

  useEffect(() => {
    void (async () => {
      try {
        const session = await getAppSession();
        if (session?.role !== "admin") {
          window.location.replace(session ? homePathForRole(session.role) : "/login");
          return;
        }
        await refreshHistory();
      } catch (error) {
        alert(error instanceof Error ? error.message : "Could not load the admin page.");
      }
    })();
  }, []);

  async function refreshHistory() {
    setHistory(await db.timetableSets.orderBy("createdAt").reverse().toArray());
  }

  function downloadTemplate() {
    const workbook = XLSX.utils.book_new();
    const example = [{
      Day: "Monday", Slot: "10:30-11:30", "Subject Code": "DSA", "Subject Name": "Data Structures", "Teacher Code": "MriaFhm", "Teacher Name": "Mriam Fahim", Department: "Computing", Programme: "FA26-BSCS-A", Section: "FA26-BSCS-A", Room: "B11", "Lecture Type": "Lecture",
    }];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(example, { header: structuredColumns }), "Timetable");
    XLSX.writeFile(workbook, "rius-timetable-template.xlsx");
  }

  async function importStructuredFile(file: File) {
    if (!effectiveFrom) {
      alert("Choose an effective-from date first.");
      return;
    }

    setBusy(true);
    setStructuredCount(0);
    setStructuredFileName(file.name);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });

      const classes: TimetableClass[] = rows.flatMap((row) => {
        const day = dayNumber(structuredValue(row, ["Day"]));
        const slot = structuredValue(row, ["Slot", "Time Slot", "Class Time"]);
        const section = structuredValue(row, ["Section"]);
        if (!day || !slot || !section) return [];

        return [{
          id: crypto.randomUUID(),
          effectiveFrom,
          dayOfWeek: day,
          slot,
          subjectCode: structuredValue(row, ["Subject Code", "Course Code"]),
          subjectName: structuredValue(row, ["Subject Name", "Course Title", "Subject"]),
          teacherCode: structuredValue(row, ["Teacher Code", "Resource Person"]),
          teacherName: structuredValue(row, ["Teacher Name"]),
          department: structuredValue(row, ["Department", "Dept."]) || "Computing",
          programme: structuredValue(row, ["Programme"]) || section,
          section,
          room: structuredValue(row, ["Room"]),
          lectureType: /^lab/i.test(structuredValue(row, ["Lecture Type", "Type"])) ? "Lab" : "Lecture",
          sourcePage: 0,
          confidence: structuredValue(row, ["Room"]) ? "high" : "review",
        }];
      });

      await uploadTimetableClasses(classes);
      await db.timetableClasses.where("effectiveFrom").equals(effectiveFrom).delete();
      await db.timetableClasses.bulkPut(classes);

      const setId = crypto.randomUUID();
      const now = new Date().toISOString();
      const set: TimetableSet = {
        id: setId,
        effectiveFrom,
        programmeFile: file.name,
        teacherFile: "Structured import",
        roomFile: "Structured import",
        programmePages: 1,
        teacherPages: 0,
        roomPages: 0,
        createdAt: now,
        status: "ready",
        detectedClasses: classes.length,
      };
      await queueTimetableSet(set);
      await syncNow();
      const pendingMetadata = await db.syncOutbox.get(`timetableSet:${setId}`);
      if (pendingMetadata) {
        throw new Error(`Timetable classes were uploaded, but timetable metadata could not be synced: ${pendingMetadata.error || "Try syncing again."}`);
      }
      await refreshHistory();
      setStructuredCount(classes.length);
      setSaved(false);
    } catch (error) {
      alert(error instanceof Error ? error.message : "Could not import the structured timetable.");
    } finally {
      setBusy(false);
    }
  }

  async function inspectFile(key: PerspectiveKey, file: File | undefined) {
    setParsed(current => ({ ...current, [key]: undefined }));
    setFiles(current => ({ ...current, [key]: null }));
    if (!file) {
      setFiles((current) => ({ ...current, [key]: null }));
      setPageCounts((current) => ({ ...current, [key]: 0 }));
      setPreviewText((current) => ({ ...current, [key]: [] }));
      setSaved(false);
      return;
    }

    setBusy(true);
    setSaved(false);
    try {
      const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      setPageCounts((current) => ({ ...current, [key]: document.numPages }));
      const page = await document.getPage(1);
      const content = await page.getTextContent();
      await document.destroy();
      const records = await parseTimetablePdf(file, key);
      setParsed(current => ({ ...current, [key]: records }));
      setFiles((current) => ({ ...current, [key]: file }));
      setPreviewText((current) => ({
        ...current,
        [key]: content.items.filter((item) => "str" in item).map((item) => item.str).filter(Boolean).slice(0, 40),
      }));
    } catch (error) {
      alert(error instanceof Error ? error.message : `Could not inspect ${file.name}.`);
    } finally {
      setBusy(false);
    }
  }

  async function saveCombinedSet() {
    if (!effectiveFrom) {
      alert("Choose an effective-from date.");
      return;
    }

    if (!previewClasses?.length) return;
    const missing = perspectives.find((item) => !files[item.key]);
    if (missing) {
      alert(`Add the ${missing.label}.`);
      return;
    }

    setBusy(true);
    try {
      const setId = crypto.randomUUID();
      const now = new Date().toISOString();

      const set: TimetableSet = {
        id: setId,
        effectiveFrom,
        programmeFile: files.programme!.name,
        teacherFile: files.teacher!.name,
        roomFile: files.room!.name,
        programmePages: pageCounts.programme,
        teacherPages: pageCounts.teacher,
        roomPages: pageCounts.room,
        createdAt: now,
        status: "draft",
      };

      await queueTimetableSet(set);

      const importRows: TimetableImport[] = perspectives.map((item) => ({
        id: `${setId}-${item.key}`,
        effectiveFrom,
        perspective: item.key === "programme" ? "Programme" : item.key === "teacher" ? "Teacher" : "Room",
        fileName: files[item.key]!.name,
        pageCount: pageCounts[item.key],
        createdAt: now,
        status: "draft" as const,
      }));

      await db.timetableImports.bulkPut(importRows);

      const boxRows: ExtractedBox[] = perspectives.flatMap((item) =>
        previewText[item.key].map((text, index) => ({
          id: `${setId}-${item.key}-${index}`,
          importId: setId,
          page: 1,
          text,
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          corrected: false,
        }))
      );

      await db.extractedBoxes.bulkPut(boxRows);

      const importedClasses = previewClasses.map(item => ({ ...item, effectiveFrom, id: crypto.randomUUID() }));
      await uploadTimetableClasses(importedClasses);
      await db.timetableClasses.where("effectiveFrom").equals(effectiveFrom).delete();
      await db.timetableClasses.bulkPut(importedClasses);

      const readySet: TimetableSet = { ...set, status: "ready", detectedClasses: importedClasses.length };
      await queueTimetableSet(readySet);
      await syncNow();
      const pendingMetadata = await db.syncOutbox.get(`timetableSet:${setId}`);
      if (pendingMetadata) {
        throw new Error(`Timetable classes were uploaded, but timetable metadata could not be synced: ${pendingMetadata.error || "Try syncing again."}`);
      }
      setStructuredCount(0);
      setStructuredFileName("");
      setDetectedClasses(importedClasses.length);
      await refreshHistory();
      setSaved(true);
    } catch (error) {
      alert(error instanceof Error ? error.message : "Could not publish the timetable.");
    } finally {
      setBusy(false);
    }
  }

  const complete = perspectives.every((item) => Boolean(files[item.key])) && Boolean(effectiveFrom);

  return (
    <main className="admin-page">
      <PageHeader title="Import timetable" />

      <section className="admin-content">
        {!effectiveFrom && <p className="date-tip">Choose the date this timetable takes effect.</p>}
        <div className="set-settings">
          <label>
            Effective from
            <input disabled={busy} type="date" value={effectiveFrom} onChange={(event) => { setEffectiveFrom(event.target.value); setSaved(false); setStructuredCount(0); setStructuredFileName(""); }} />
          </label>
          <div>
            <div className="format-picker" role="group" aria-label="Import format">
              <button aria-pressed={format === "pdf"} onClick={() => setFormat("pdf")} disabled={busy}>Three PDFs</button>
              <button aria-pressed={format === "sheet"} onClick={() => setFormat("sheet")} disabled={busy}>Excel or CSV</button>
            </div>
          </div>
        </div>

        {format === "sheet" ? <section className="structured-import">
          <div className="structured-heading">
            <div className="file-icon"><FileSpreadsheet size={20} /></div>
            <div>
              <p className="eyebrow">Spreadsheet</p>
              <h2>Import a structured timetable</h2>
              <p>Choosing a file imports it immediately for the selected date.</p>
            </div>
          </div>
          <div className="structured-actions">
            <button type="button" onClick={downloadTemplate}><Download size={17} /> Download template</button>
            <label className="structured-upload">
              <Upload size={17} />
              <span>{busy ? "Importing..." : structuredFileName || "Choose Excel or CSV"}</span>
              <input disabled={busy || !effectiveFrom} type="file" accept=".xlsx,.xls,.csv" onChange={(event) => event.target.files?.[0] && importStructuredFile(event.target.files[0])} />
            </label>
          </div>
          {structuredCount > 0 && <p role="status" className="structured-count"><Check size={16} /> {structuredCount} timetable rows imported</p>}
        </section> : <>
        <div className="import-progress" role="status"><strong>Upload timetable PDFs</strong><span>{perspectives.filter(item => files[item.key]).length} of 3 selected</span></div>
        <div className="perspective-grid">
          {perspectives.map((item) => (
            <article className="perspective-card" key={item.key}>
              <div className="perspective-title">
                <div className="file-icon"><FileText size={20} /></div>
                <div>
                  <h2>{item.label}</h2>
                  <p>{item.description}</p>
                </div>
              </div>

              <label className="perspective-upload">
                <Upload size={18} />
                <span>{files[item.key]?.name || "Choose PDF"}</span>
                <input disabled={busy} type="file" accept="application/pdf" onChange={(event) => inspectFile(item.key, event.target.files?.[0])} />
              </label>

              {pageCounts[item.key] > 0 && (
                <div className="page-proof"><Check size={15} /> {pageCounts[item.key]} pages detected</div>
              )}

              {previewText[item.key].length > 0 && (
                <div className="first-page-preview">
                  <span>First-page text preview</span>
                  {previewText[item.key].slice(0, 8).map((text, index) => <p key={`${item.key}-${index}`}>{text}</p>)}
                </div>
              )}
            </article>
          ))}
        </div>

        {saved && <p role="status" className="detected-count"><Check size={16} /> {detectedClasses} classes detected and saved</p>}

        {previewClasses && <section className="import-history">
          <h2>Programme PDF · {previewClasses.length} class slots</h2>
          {!previewClasses.length ? <p role="alert">No classes detected. Check that the PDF contains selectable text or import an Excel or CSV timetable.</p> :
            <div style={{ overflow: "auto", maxHeight: 350 }}>
              <p>Check the rows before publishing. {previewClasses.filter(c => c.confidence === "review").length} need review.</p>
              <table style={{ width: "100%", textAlign: "left", borderSpacing: 8 }}>
                <thead><tr>{["Page", "Day", "Time", "Section", "Subject", "Teacher", "Room", "Check"].map(label => <th key={label}>{label}</th>)}</tr></thead>
                <tbody>{previewClasses.map(c => <tr key={c.id}>
                  <td>{c.sourcePage}</td><td>{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][c.dayOfWeek]}</td>
                  <td>{c.slot}</td><td>{c.section}</td><td>{[...new Set([c.subjectCode,c.subjectName])].join(" ")}</td>
                  <td>{c.teacherCode || "—"} {c.teacherName}</td><td>{c.room || "—"}</td><td>{c.confidence === "review" ? "Review" : ""}</td>
                </tr>)}</tbody>
              </table>
            </div>}
        </section>}

        <button className="save-set-button" disabled={!complete || busy || !previewClasses?.length} onClick={saveCombinedSet}>
          {saved ? <Check size={18} /> : null}
          {saved ? "Timetable published" : busy ? "Processing timetable" : "Publish timetable"}
        </button>
        </>}
        <section className="import-history">
          <div className="history-heading">
            <div><p className="eyebrow">Import history</p><h2>Saved timetable sets</h2></div>
            <span>{history.length} saved</span>
          </div>
          {history.map((item) => (
            <article className="history-row" key={item.id}>
              <div>
                <strong>Effective {item.effectiveFrom}</strong>
                <p>{item.detectedClasses ?? 0} classes detected · {item.status}</p>
              </div>
              <div className="history-files">
                <span>Programme: {item.programmeFile}</span>
                <span>Teacher: {item.teacherFile}</span>
                <span>Room: {item.roomFile}</span>
              </div>
              <time>{new Date(item.createdAt).toLocaleString()}</time>
            </article>
          ))}
          {history.length === 0 && <p className="history-empty">No timetable sets have been saved yet.</p>}
        </section>
      </section>
    </main>
  );
}

