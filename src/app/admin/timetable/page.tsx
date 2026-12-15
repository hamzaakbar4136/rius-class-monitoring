"use client";

import { useEffect, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import { ArrowLeft, Check, FileText, Upload } from "lucide-react";
import { db, type ExtractedBox, type TimetableImport, type TimetableSet } from "@/lib/db";
import { queueTimetableSet } from "@/lib/sync";
import { getLocalSession, signOutLocal } from "@/lib/auth";
import { parseProgrammePdf } from "@/lib/timetable";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

const perspectives = [
  { key: "programme", label: "Programme / class timetable", description: "Student and programme perspective" },
  { key: "teacher", label: "Teacher timetable", description: "Resource person perspective" },
  { key: "room", label: "Room timetable", description: "Classroom and free-room perspective" },
] as const;

type PerspectiveKey = typeof perspectives[number]["key"];

type SelectedFiles = Record<PerspectiveKey, File | null>;

export default function AdminTimetablePage() {
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [files, setFiles] = useState<SelectedFiles>({ programme: null, teacher: null, room: null });
  const [pageCounts, setPageCounts] = useState<Record<PerspectiveKey, number>>({ programme: 0, teacher: 0, room: 0 });
  const [previewText, setPreviewText] = useState<Record<PerspectiveKey, string[]>>({ programme: [], teacher: [], room: [] });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [detectedClasses, setDetectedClasses] = useState(0);
  const [history, setHistory] = useState<TimetableSet[]>([]);

  useEffect(() => {
    const session = getLocalSession();
    if (session?.role !== "admin") window.location.replace(session ? "/monitor" : "/login");
    void refreshHistory();
  }, []);

  async function refreshHistory() {
    setHistory(await db.timetableSets.orderBy("createdAt").reverse().toArray());
  }

  async function inspectFile(key: PerspectiveKey, file: File | undefined) {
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
      setFiles((current) => ({ ...current, [key]: file }));
      setPageCounts((current) => ({ ...current, [key]: document.numPages }));
      const page = await document.getPage(1);
      const content = await page.getTextContent();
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

    const missing = perspectives.find((item) => !files[item.key]);
    if (missing) {
      alert(`Add the ${missing.label}.`);
      return;
    }

    setBusy(true);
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

    const importedClasses = await parseProgrammePdf(files.programme!, effectiveFrom);
    await db.timetableClasses.where("effectiveFrom").equals(effectiveFrom).delete();
    await db.timetableClasses.bulkPut(importedClasses);

    const readySet: TimetableSet = { ...set, status: "ready", detectedClasses: importedClasses.length };
    await db.timetableSets.put(readySet);
    setDetectedClasses(importedClasses.length);
    await refreshHistory();
    setSaved(true);
    setBusy(false);
  }

  const complete = perspectives.every((item) => Boolean(files[item.key])) && Boolean(effectiveFrom);

  return (
    <main className="admin-page">
      <header className="admin-header">
        <a className="admin-back" href="/" aria-label="Back to timetable import"><ArrowLeft size={20} /></a>
        <div>
          <p className="eyebrow">Admin timetable</p>
          <h1>Import timetable set</h1>
        </div>
        <div className="admin-nav-actions">
          <a href="/admin/users">Users</a>
          <button type="button" onClick={() => { signOutLocal(); window.location.replace("/login"); }}>Sign out</button>
        </div>
      </header>

      <section className="admin-content">
        <div className="set-settings">
          <label>
            Effective from
            <input type="date" value={effectiveFrom} onChange={(event) => { setEffectiveFrom(event.target.value); setSaved(false); }} />
          </label>
          <div>
            <p className="eyebrow">Import version</p>
            <strong>Three perspectives, one timetable set</strong>
          </div>
        </div>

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
                <input type="file" accept="application/pdf" onChange={(event) => inspectFile(item.key, event.target.files?.[0])} />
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

        {saved && <p className="detected-count"><Check size={16} /> {detectedClasses} classes detected and saved</p>}

        <button className="save-set-button" disabled={!complete || busy} onClick={saveCombinedSet}>
          {saved ? <Check size={18} /> : null}
          {saved ? "Timetable set saved locally" : busy ? "Processing PDFs" : "Save all three PDFs as one timetable set"}
        </button>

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
