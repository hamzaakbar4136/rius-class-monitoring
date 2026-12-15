"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ArrowLeft, Download, FileSpreadsheet, Upload } from "lucide-react";
import { db, type ExcelRow } from "@/lib/db";
import { getLocalSession, signOutLocal } from "@/lib/auth";

const columns = [
  "S#", "Date", "Dept.", "Course Title", "Programme", "Section",
  "Resource Person", "Class Time", "Lecture Type (Theory/Lab)", "Room",
  "Status", "Remarks", "Make up Date", "Time", "Rooms", "Status",
];

function value(row: Record<string, unknown>, names: string[]) {
  const normalizedNames = names.map((name) => name.trim().toLowerCase());
  const found = Object.entries(row).find(([key]) => normalizedNames.includes(key.trim().toLowerCase()))?.[1];
  return found == null ? "" : String(found);
}

export default function ExcelPage() {
  const [rows, setRows] = useState<ExcelRow[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [teacher, setTeacher] = useState("");
  const [makeupStatus, setMakeupStatus] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const session = getLocalSession();
    if (session?.role !== "admin") {
      window.location.replace(session ? "/monitor" : "/login");
      return;
    }
    void db.excelRows.toArray().then(setRows);
  }, []);

  async function importWorkbook(file: File) {
    setMessage("");
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const imported: ExcelRow[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: "" });
      sheetRows.forEach((row, index) => {
        const status = value(row, ["Status"]);
        const flags: string[] = [];
        const department = value(row, ["Dept.", "Department"]);
        const programme = value(row, ["Programme"]);
        const section = value(row, ["Section"]);
        const resourcePerson = value(row, ["Resource Person"]);

        if (department && !["Computing", "Non-Computing"].includes(department)) flags.push("Department spelling needs review");
        if (programme && !/^FA\d{2}-/.test(programme)) flags.push("Programme format needs review");
        if (section && !/^FA\d{2}-/.test(section)) flags.push("Section format needs review");
        if (resourcePerson && /\s{2,}|[^A-Za-z0-9&.-]/.test(resourcePerson)) flags.push("Resource person spelling needs review");

        imported.push({
          id: crypto.randomUUID(),
          serial: Number(value(row, ["S#", "S# ", "S #"])) || 0,
          date: value(row, ["Date"]),
          department,
          courseTitle: value(row, ["Course Title"]),
          programme,
          section,
          resourcePerson,
          classTime: value(row, ["Class Time"]),
          lectureType: value(row, ["Lecture Type (Theory/Lab)", "Lecture Type"]),
          room: value(row, ["Room"]),
          status,
          remarks: value(row, ["Remarks"]),
          makeupDate: value(row, ["Make up Date"]),
          makeupTime: value(row, ["Time"]),
          makeupRooms: value(row, ["Rooms"]),
          makeupStatus: value(row, ["Status"]),
          sourceSheet: sheetName,
          sourceRow: index + 2,
          flags,
        });
      });
    }

    await db.excelRows.clear();
    await db.excelRows.bulkPut(imported);
    setRows(imported);
    setMessage(`${imported.length} rows imported. ${imported.filter((row) => row.flags.length).length} rows need review.`);
  }

  const visibleRows = useMemo(() => rows.filter((row) => {
    const byTeacher = !teacher || row.resourcePerson.toLowerCase().includes(teacher.toLowerCase());
    const byMakeup = !makeupStatus || row.makeupStatus === makeupStatus;
    const rowDate = row.date.replaceAll("/", "-");
    const byFrom = !dateFrom || rowDate >= dateFrom;
    const byTo = !dateTo || rowDate <= dateTo;
    return byTeacher && byMakeup && byFrom && byTo;
  }), [rows, teacher, makeupStatus, dateFrom, dateTo]);

  function exportWorkbook() {
    const mainRows = visibleRows.map((row, index) => ({
      [columns[0]]: index + 1,
      [columns[1]]: row.date,
      [columns[2]]: row.department,
      [columns[3]]: row.courseTitle,
      [columns[4]]: row.programme,
      [columns[5]]: row.section,
      [columns[6]]: row.resourcePerson,
      [columns[7]]: row.classTime,
      [columns[8]]: row.lectureType,
      [columns[9]]: row.room,
      [columns[10]]: row.status,
      [columns[11]]: row.remarks,
      [columns[12]]: row.makeupDate,
      [columns[13]]: row.makeupTime,
      [columns[14]]: row.makeupRooms,
      [columns[15]]: row.makeupStatus,
    }));

    const lateRows = visibleRows
      .filter((row) => row.status === "Late")
      .map((row, index) => ({
        [columns[0]]: index + 1,
        [columns[1]]: row.date,
        [columns[2]]: row.department,
        [columns[3]]: row.courseTitle,
        [columns[4]]: row.programme,
        [columns[5]]: row.section,
        [columns[6]]: row.resourcePerson,
        [columns[7]]: row.classTime,
        [columns[8]]: row.lectureType,
        [columns[9]]: row.room,
        [columns[11]]: row.remarks,
      }));

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(mainRows, { header: columns }), "Monitoring");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(lateRows), "Late");
    XLSX.writeFile(workbook, `class-monitoring-${dateFrom || "all"}-${dateTo || "dates"}.xlsx`);
  }

  return (
    <main className="excel-page">
      <header className="excel-header">
        <a className="excel-back" href="/monitor" aria-label="Back to monitor"><ArrowLeft size={20} /></a>
        <div><p className="eyebrow">Excel</p><h1>Import and export</h1></div>
        <button className="excel-export" onClick={exportWorkbook}><Download size={17} /> Export</button>
      </header>

      <section className="excel-actions">
        <label className="excel-upload">
          <Upload size={18} /> Choose workbook
          <input type="file" accept=".xlsx,.xls" onChange={(event) => event.target.files?.[0] && importWorkbook(event.target.files[0])} />
        </label>
        <label>From <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></label>
        <label>To <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></label>
        <label>Teacher <input value={teacher} onChange={(event) => setTeacher(event.target.value)} placeholder="Code or name" /></label>
        <label>Makeup
          <select value={makeupStatus} onChange={(event) => setMakeupStatus(event.target.value)}>
            <option value="">All</option>
            <option>Pending</option>
            <option>Completed</option>
          </select>
        </label>
      </section>

      {message && <p className="excel-message">{message}</p>}

      <section className="excel-list">
        <div className="excel-summary"><span>{visibleRows.length} rows</span><FileSpreadsheet size={18} /></div>
        {visibleRows.map((row) => (
          <article className="excel-row" key={row.id}>
            <div><strong>{row.courseTitle || "Untitled course"}</strong><span>{row.resourcePerson || "Unknown resource person"}</span></div>
            <div><span>{row.date}</span><span>{row.status}</span></div>
            {row.flags.length > 0 && <div className="excel-flags">{row.flags.map((flag) => <p key={flag}>{flag} · {row.sourceSheet} row {row.sourceRow}</p>)}</div>}
          </article>
        ))}
        {visibleRows.length === 0 && <p className="excel-empty">No imported rows match this view.</p>}
      </section>
    </main>
  );
}
