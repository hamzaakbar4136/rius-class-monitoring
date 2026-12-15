"use client";

import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import { Check, FileText, Upload } from "lucide-react";
import { db, type ExtractedBox, type TimetableImport } from "@/lib/db";
import { getLocalSession } from "@/lib/auth";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

type Perspective = TimetableImport["perspective"];

export default function Home() {
  useEffect(() => {
    const session = getLocalSession();
    window.location.replace(session?.role === "admin" ? "/admin/timetable" : session?.role === "monitor" ? "/monitor" : "/login");
  }, []);

  const [perspective, setPerspective] = useState<Perspective>("Programme");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [fileName, setFileName] = useState("");
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [boxes, setBoxes] = useState<ExtractedBox[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  async function renderPage(document: pdfjs.PDFDocumentProxy, number: number) {
    const page = await document.getPage(number);
    const viewport = page.getViewport({ scale: 1.25 });
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: context, viewport }).promise;

    const text = await page.getTextContent();
    setBoxes((current) => {
      const importId = (document as any).fingerprint ?? "draft";
      const others = current.filter((box) => box.page !== number);
      const extracted = text.items
        .filter((item) => "str" in item)
        .map((item, index) => ({
          id: `${importId}-${number}-${index}`,
          importId,
          page: number,
          text: item.str,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width,
          height: item.height,
          corrected: false,
        }));
      return [...others, ...extracted];
    });
  }

  async function importPdf(file: File) {
    setBusy(true);
    setSaved(false);
    setFileName(file.name);
    setBoxes([]);
    setPageNumber(1);
    try {
      const bytes = await file.arrayBuffer();
      const document = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
      setPageCount(document.numPages);
      await renderPage(document, 1);
      (canvasRef.current as any)._document = document;
    } catch (error) {
      alert(error instanceof Error ? error.message : "Could not read this PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function changePage(number: number) {
    const document = (canvasRef.current as any)?._document as pdfjs.PDFDocumentProxy | undefined;
    if (!document || number < 1 || number > document.numPages) return;
    setPageNumber(number);
    setBusy(true);
    await renderPage(document, number);
    setBusy(false);
  }

  function updateBox(id: string, text: string) {
    setBoxes((current) => current.map((box) => box.id === id ? { ...box, text, corrected: true } : box));
  }

  async function saveDraft() {
    if (!effectiveFrom) {
      alert("Choose an effective-from date.");
      return;
    }
    if (!pageCount) {
      alert("Choose a PDF first.");
      return;
    }
    const importId = crypto.randomUUID();
    await db.timetableImports.put({
      id: importId,
      effectiveFrom,
      perspective,
      fileName,
      pageCount,
      createdAt: new Date().toISOString(),
      status: "draft",
    });
    await db.extractedBoxes.bulkPut(boxes.map((box) => ({ ...box, importId })));
    setSaved(true);
  }

  const currentPageBoxes = boxes.filter((box) => box.page === pageNumber);

  return (
    <main>
      <header className="topbar">
        <div>
          <p className="eyebrow">Stage 1</p>
          <h1>Timetable Import</h1>
        </div>
        <div className="header-actions">
          <a className="local-status" href="/login">Sign in</a>
          <a className="local-status" href="/admin/timetable">Admin import</a>
          <a className="local-status" href="/monitor">Daily monitor</a>
        </div>
      </header>

      <section className="controls">
        <label>
          Effective from
          <input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} />
        </label>
        <label>
          PDF perspective
          <select value={perspective} onChange={(event) => setPerspective(event.target.value as Perspective)}>
            <option>Programme</option>
            <option>Teacher</option>
            <option>Room</option>
          </select>
        </label>
        <label className="upload-button">
          <Upload size={18} />
          <span>{fileName || "Choose PDF"}</span>
          <input type="file" accept="application/pdf" onChange={(event) => event.target.files?.[0] && importPdf(event.target.files[0])} />
        </label>
      </section>

      <section className="workspace">
        <div className="preview-panel">
          <div className="preview-header">
            <span><FileText size={17} /> Page {pageNumber} of {pageCount || "—"}</span>
            <div className="pager">
              <button disabled={pageNumber <= 1 || busy} onClick={() => changePage(pageNumber - 1)}>Previous</button>
              <button disabled={!pageCount || pageNumber >= pageCount || busy} onClick={() => changePage(pageNumber + 1)}>Next</button>
            </div>
          </div>
          <div className="canvas-wrap">
            {!pageCount && <p className="empty-state">Choose a timetable PDF to preview it here.</p>}
            <canvas ref={canvasRef} />
          </div>
        </div>

        <aside className="review-panel">
          <div className="review-header">
            <div>
              <p className="eyebrow">Extracted text</p>
              <h2>Review page {pageNumber}</h2>
            </div>
            <span>{currentPageBoxes.length} items</span>
          </div>
          <div className="text-list">
            {currentPageBoxes.length === 0 && <p className="empty-copy">No text items on this page.</p>}
            {currentPageBoxes.map((box) => (
              <input
                key={box.id}
                value={box.text}
                onChange={(event) => updateBox(box.id, event.target.value)}
                className={box.corrected ? "corrected" : ""}
                aria-label="Extracted timetable text"
              />
            ))}
          </div>
          <button className="save-button" disabled={busy} onClick={saveDraft}>
            {saved ? <Check size={18} /> : null}
            {saved ? "Draft saved locally" : "Save draft"}
          </button>
        </aside>
      </section>
    </main>
  );
}
