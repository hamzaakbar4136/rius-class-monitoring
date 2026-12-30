"use client";

import PageHeader from "@/app/PageHeader";

import { useEffect, useMemo, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import * as XLSX from "xlsx";
import { Check, Download, FileSpreadsheet, FileText, Upload } from "lucide-react";
import Review from "./Review";
import { getAppSession, homePathForRole } from "@/lib/auth";
import { verifyClasses } from "@/lib/timetable-page";
import { parseTimetablePdf } from "@/lib/timetable";
import type { TimetableClass } from "@/lib/db";
import { requireSupabase, fromTimetable, uploadTimetableClasses } from "@/lib/cloud";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

const perspectives = [
  { key: "programme", label: "Programme / class timetable", description: "Student and programme perspective" },
  { key: "teacher", label: "Teacher timetable", description: "Resource person perspective" },
  { key: "room", label: "Room timetable", description: "Classroom and free-room perspective" },
] as const;

type PerspectiveKey = (typeof perspectives)[number]["key"];

type SelectedFiles = Record<PerspectiveKey, File | null>;

const structuredColumns = [
  "Day",
  "Slot",
  "Subject Code",
  "Subject Name",
  "Teacher Code",
  "Teacher Name",
  "Department",
  "Programme",
  "Section",
  "Room",
  "Lecture Type",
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
  if (/^6$|sat/.test(normalized)) return 6;
  if (/^0$|sun/.test(normalized)) return 0;
  return -1;
}

export default function AdminTimetablePage() {
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [files, setFiles] = useState<SelectedFiles>({ programme: null, teacher: null, room: null });
  const [pageCounts, setPageCounts] = useState<Record<PerspectiveKey, number>>({
    programme: 0,
    teacher: 0,
    room: 0,
  });
  const [previewText, setPreviewText] = useState<Record<PerspectiveKey, string[]>>({
    programme: [],
    teacher: [],
    room: [],
  });
  const [format, setFormat] = useState<"pdf" | "sheet">("pdf");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [detectedClasses, setDetectedClasses] = useState(0);
  const [parsed, setParsed] = useState<Partial<Record<PerspectiveKey, TimetableClass[]>>>({});
  const previewClasses = useMemo(
    () => parsed.programme && verifyClasses(parsed.programme, parsed.teacher, parsed.room),
    [parsed],
  );
  const [history, setHistory] = useState<{ id: string; effective_from: string; saved_at: string }[]>([]);
  const [draft, setDraft] = useState<TimetableClass[]>();
  const [restore, setRestore] = useState<TimetableClass[]>();
  const [structuredFileName, setStructuredFileName] = useState("");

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
    const { data, error } = await requireSupabase()
      .from("schedule_versions")
      .select("id,effective_from,saved_at")
      .order("saved_at", { ascending: false });
    if (error) throw Error(error.message);
    setHistory(data || []);
  }

  function downloadTemplate() {
    const workbook = XLSX.utils.book_new();
    const example = [
      {
        Day: "Monday",
        Slot: "10:30-11:30",
        "Subject Code": "DSA",
        "Subject Name": "Data Structures",
        "Teacher Code": "MriaFhm",
        "Teacher Name": "Mriam Fahim",
        Department: "Computing",
        Programme: "FA26-BSCS-A",
        Section: "FA26-BSCS-A",
        Room: "B11",
        "Lecture Type": "Lecture",
      },
    ];
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(example, { header: structuredColumns }),
      "Timetable",
    );
    XLSX.writeFile(workbook, "rius-timetable-template.xlsx");
  }

  async function importStructuredFile(file: File) {
    if (!effectiveFrom) {
      alert("Choose an effective-from date first.");
      return;
    }

    setBusy(true);
    setDraft(undefined);
    setRestore(undefined);
    setSaved(false);
    setStructuredFileName(file.name);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });

      const classes: TimetableClass[] = rows.flatMap((row) => {
        const day = dayNumber(structuredValue(row, ["Day"]));
        const slot = structuredValue(row, ["Slot", "Time Slot", "Class Time"])
          .replace(/\s*(?:to|–|—|-)\s*/gi, "-")
          .replace(/\b0(\d):/g, "$1:");
        const section = structuredValue(row, ["Section"]);
        if (day < 0 || !slot || !section) throw Error("Every row needs a weekday, slot and section.");

        return [
          {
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
          },
        ];
      });

      setDraft(classes);
    } catch (error) {
      alert(error instanceof Error ? error.message : "Could not import the structured timetable.");
    } finally {
      setBusy(false);
    }
  }

  async function inspectFile(key: PerspectiveKey, file: File | undefined) {
    setRestore(undefined);
    setParsed((current) => ({ ...current, [key]: undefined }));
    setFiles((current) => ({ ...current, [key]: null }));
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
      if (!records.length)
        throw Error("No timetable rows found in " + file.name + ". Check the PDF type or use Excel.");
      setParsed((current) => ({ ...current, [key]: records }));
      setFiles((current) => ({ ...current, [key]: file }));
      setPreviewText((current) => ({
        ...current,
        [key]: content.items
          .filter((item) => "str" in item)
          .map((item) => item.str)
          .filter(Boolean)
          .slice(0, 40),
      }));
    } catch (error) {
      alert(error instanceof Error ? error.message : `Could not inspect ${file.name}.`);
    } finally {
      setBusy(false);
    }
  }

  async function publish(rows: TimetableClass[]) {
    setBusy(true);
    try {
      await uploadTimetableClasses(rows.map((row) => ({ ...row, id: crypto.randomUUID(), effectiveFrom })));
      setDetectedClasses(rows.length);
      setSaved(true);
      await refreshHistory();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }
  async function chooseFiles(list: FileList | null) {
    if (!list) return;
    setBusy(true);
    try {
      const mapped = new Map<PerspectiveKey, File>();
      for (const file of Array.from(list)) {
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        let title = "";
        try {
          const content = await (await doc.getPage(1)).getTextContent();
          const heading = content.items
            .filter((item) => "str" in item && item.height > 25)
            .sort((a, b) => ("transform" in b ? b.transform[5] : 0) - ("transform" in a ? a.transform[5] : 0))[0];
          if (heading && "str" in heading) title = heading.str.trim();
        } finally {
          await doc.destroy();
        }
        const key = /^teacher\b/i.test(title)
          ? "teacher"
          : /^(?:FA|SP)\d\d-/i.test(title)
            ? "programme"
            : /lab|^[A-Z][ -]?\d+$/i.test(title)
              ? "room"
              : /classroom|room/i.test(file.name)
                ? "room"
                : /teacher|faculty/i.test(file.name)
                  ? "teacher"
                  : /class|programme|section/i.test(file.name)
                    ? "programme"
                    : null;
        if (!key || mapped.has(key))
          return alert(
            "Choose one PDF each named Class, Teacher and Classroom, or use the separate upload buttons.",
          );
        mapped.set(key, file);
      }
      if (mapped.size !== 3) return alert("Select all three timetable PDFs together.");
      for (const [key, file] of mapped) await inspectFile(key, file);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Unable to identify files");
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
            <input
              disabled={busy}
              type="date"
              value={effectiveFrom}
              onChange={(event) => {
                setEffectiveFrom(event.target.value);
                setSaved(false);
              }}
            />
          </label>
          <div>
            <div className="format-picker" role="group" aria-label="Import format">
              <button
                aria-pressed={format === "pdf"}
                onClick={() => {
                  setFormat("pdf");
                  setRestore(undefined);
                  setSaved(false);
                }}
                disabled={busy}
              >
                Three PDFs
              </button>
              <button
                aria-pressed={format === "sheet"}
                onClick={() => {
                  setFormat("sheet");
                  setRestore(undefined);
                  setSaved(false);
                }}
                disabled={busy}
              >
                Excel or CSV
              </button>
            </div>
          </div>
        </div>

        {format === "sheet" ? (
          <section className="structured-import">
            <div className="structured-heading">
              <div className="file-icon">
                <FileSpreadsheet size={20} />
              </div>
              <div>
                <p className="eyebrow">Spreadsheet</p>
                <h2>Import a structured timetable</h2>
                <p>Review the detected rows before publishing.</p>
              </div>
            </div>
            <div className="structured-actions">
              <button type="button" onClick={downloadTemplate}>
                <Download size={17} /> Download template
              </button>
              <label className="structured-upload">
                <Upload size={17} />
                <span>{busy ? "Reading..." : structuredFileName || "Choose Excel or CSV"}</span>
                <input
                  disabled={busy || !effectiveFrom}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(event) => event.target.files?.[0] && importStructuredFile(event.target.files[0])}
                />
              </label>
            </div>
          </section>
        ) : (
          <>
            <label className="perspective-upload">
              <Upload size={18} /> Choose all three PDFs together
              <input
                type="file"
                multiple
                accept="application/pdf"
                disabled={busy}
                onChange={(e) => void chooseFiles(e.target.files)}
              />
            </label>
            <div className="import-progress" role="status">
              <strong>Upload timetable PDFs</strong>
              <span>{perspectives.filter((item) => files[item.key]).length} of 3 selected</span>
            </div>
            <div className="perspective-grid">
              {perspectives.map((item) => (
                <article className="perspective-card" key={item.key}>
                  <div className="perspective-title">
                    <div className="file-icon">
                      <FileText size={20} />
                    </div>
                    <div>
                      <h2>{item.label}</h2>
                      <p>{item.description}</p>
                    </div>
                  </div>

                  <label className="perspective-upload">
                    <Upload size={18} />
                    <span>{files[item.key]?.name || "Choose PDF"}</span>
                    <input
                      disabled={busy}
                      type="file"
                      accept="application/pdf"
                      onChange={(event) => inspectFile(item.key, event.target.files?.[0])}
                    />
                  </label>

                  {pageCounts[item.key] > 0 && (
                    <div className="page-proof">
                      <Check size={15} /> {pageCounts[item.key]} pages detected
                    </div>
                  )}

                  {previewText[item.key].length > 0 && (
                    <div className="first-page-preview">
                      <span>First-page text preview</span>
                      {previewText[item.key].slice(0, 8).map((text, index) => (
                        <p key={`${item.key}-${index}`}>{text}</p>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
        {busy && <p role="status">Processing timetable…</p>}
        {saved ? (
          <p role="status" className="detected-count">
            <Check size={16} />
            {detectedClasses} periods published
          </p>
        ) : (
          <>
            {restore && (
              <div className="tools">
                <strong>Editing saved version · Choose the effective date above to restore it.</strong>
                <button onClick={() => setRestore(undefined)}>Cancel</button>
              </div>
            )}
            {restore ? (
              <Review input={restore} date={effectiveFrom} busy={busy} publish={publish} />
            ) : format === "sheet" ? (
              draft && <Review input={draft} date={effectiveFrom} busy={busy} publish={publish} />
            ) : (
              complete &&
              previewClasses && (
                <Review input={previewClasses} date={effectiveFrom} busy={busy} publish={publish} />
              )
            )}
          </>
        )}
        <section className="import-history">
          <div className="history-heading">
            <div>
              <p className="eyebrow">Import history</p>
              <h2>Saved timetable sets</h2>
            </div>
            <span>{history.length} saved</span>
          </div>
          {history.map((item) => (
            <article className="history-row" key={item.id}>
              <div>
                <strong>Effective {item.effective_from}</strong>
              </div>
              <time>{new Date(item.saved_at).toLocaleString()}</time>
              <button
                disabled={busy}
                onClick={async () => {
                  const { data, error } = await requireSupabase()
                    .from("schedule_versions")
                    .select("entries")
                    .eq("id", item.id)
                    .single();
                  if (error) return alert(error.message);
                  setRestore(data.entries.map(fromTimetable));
                  setEffectiveFrom(item.effective_from);
                  setSaved(false);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              >
                Edit / restore
              </button>
            </article>
          ))}
          {history.length === 0 && <p className="history-empty">No timetable sets have been saved yet.</p>}
        </section>
      </section>
    </main>
  );
}
