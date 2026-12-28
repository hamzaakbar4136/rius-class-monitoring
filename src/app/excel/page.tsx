"use client";

import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ArrowLeft, Download, FileSpreadsheet, Upload } from "lucide-react";
import { db, type ClassRecord, type ExcelRow } from "@/lib/db";
import { getAppSession, homePathForRole } from "@/lib/auth";
import { fetchClassRecords } from "@/lib/cloud";

const committeeWorkbookId = "official-workbook";

const columns = [
  "S#", "Date", "Dept.", "Course Title", "Programme", "Section",
  "Resource Person", "Class Time", "Lecture Type (Theory/Lab)", "Room",
  "Status", "Remarks", "Make up Date", "Time", "Rooms", "Status",
];

function normalized(value: unknown) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function findColumn(headers: unknown[], names: string[], occurrence = 0) {
  const normalizedNames = names.map((name) => name.trim().toLowerCase());
  let matches = 0;
  for (let index = 0; index < headers.length; index += 1) {
    if (!normalizedNames.includes(normalized(headers[index]))) continue;
    if (matches === occurrence) return index;
    matches += 1;
  }
  return -1;
}

function rowValue(headers: unknown[], row: unknown[], names: string[], occurrence = 0) {
  const index = findColumn(headers, names, occurrence);
  const cell = index < 0 ? "" : row[index];
  return cell == null ? "" : String(cell);
}

function rawRowValue(headers: unknown[], row: unknown[], names: string[], occurrence = 0) {
  const index = findColumn(headers, names, occurrence);
  return index < 0 ? "" : row[index] ?? "";
}

function dateToIso(value: unknown) {
  if (typeof value === "number") {
    const parts = XLSX.SSF.parse_date_code(value);
    if (parts) {
      return `${parts.y}-${String(parts.m).padStart(2, "0")}-${String(parts.d).padStart(2, "0")}`;
    }
  }

  const text = String(value ?? "").trim();
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }
  const parsed = new Date(text);
  if (text && !Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
  }
  return text;
}

function toExcelDate(value: string) {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;
}

function programmeAndSection(record: ClassRecord) {
  if (record.programme === record.section) {
    const match = record.section.match(/^(FA\d{2}-.+)-([A-Z])$/);
    if (match) return { programme: match[1], section: match[2] };
  }
  return { programme: record.programme, section: record.section };
}

function incidentKey(fields: unknown[]) {
  return fields.map(normalized).join("|");
}

function teacherKey(value: unknown) {
  return normalized(value).replace(/^(?:mr|mrs|ms|miss|dr|prof)\.?\s+/, "");
}

function roomKey(value: unknown) {
  return normalized(value).replace(/[\s-]/g, "");
}

function committeeSheet(workbook: XLSX.WorkBook) {
  const found = committeeSheets(workbook)[0];
  if (found) return found;
  throw new Error("The uploaded workbook does not contain a committee report sheet with the expected columns.");
}

function committeeSheets(workbook: XLSX.WorkBook) {
  const sheets: Array<{
    name: string;
    sheet: XLSX.WorkSheet;
    rows: unknown[][];
    headerRow: number;
    headers: unknown[];
  }> = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
    const headerRow = rows.findIndex((row) =>
      findColumn(row, ["Date"]) >= 0
      && findColumn(row, ["Course Title", "Subject Name"]) >= 0
      && findColumn(row, ["Resource Person", "Teacher"])
        >= 0
      && findColumn(row, ["Status"]) >= 0
    );
    if (headerRow >= 0) sheets.push({ name: sheetName, sheet, rows, headerRow, headers: rows[headerRow] });
  }
  return sheets;
}

type IncidentCategory = "Absent" | "Late" | "Others";

function categoryForStatus(status: string): IncidentCategory {
  if (status === "Absent") return "Absent";
  if (status === "Late") return "Late";
  return "Others";
}

function categoryForWorkbookRow(status: unknown, remarks: unknown): IncidentCategory {
  const normalizedStatus = normalized(status);
  const normalizedRemarks = normalized(remarks);
  if (normalizedStatus === "late" || /\blate\b/.test(normalizedRemarks)) return "Late";
  if (normalizedStatus === "absent" || /\babsent\b|not present in class/.test(normalizedRemarks)) return "Absent";
  return "Others";
}

function excelClassStatus(status: ClassRecord["status"]) {
  if (status === "Absent") return "Not Held";
  if (status === "Late" || status === "Present") return "Held";
  return "";
}

function excelRemark(record: ClassRecord) {
  if (record.status === "Absent") return record.reason || "Absent";
  if (record.status === "Late") return `Late${record.lateTime ? ` at ${record.lateTime}` : ""}`;
  if (record.status === "Unchecked") return "Not checked";
  return "";
}

export default function ExcelPage() {
  const [rows, setRows] = useState<ExcelRow[]>([]);
  const [records, setRecords] = useState<ClassRecord[]>([]);
  const [workbookName, setWorkbookName] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [teacher, setTeacher] = useState("");
  const [makeupStatus, setMakeupStatus] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const session = await getAppSession();
        if (session?.role !== "admin") {
          window.location.replace(session ? homePathForRole(session.role) : "/login");
          return;
        }
        const [importedRows, classRecords, workbook] = await Promise.all([
          db.excelRows.toArray(),
          fetchClassRecords(),
          db.committeeWorkbooks.get(committeeWorkbookId),
        ]);
        setRows(importedRows);
        setRecords(classRecords);
        setWorkbookName(workbook?.fileName || "");
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not load committee records.");
      }
    })();
  }, []);

  async function importWorkbook(file: File) {
    setMessage("");
    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: "array" });
    committeeSheet(workbook);
    const imported: ExcelRow[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const sheetRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
      const headers = sheetRows[0] || [];
      sheetRows.slice(1).forEach((row, index) => {
        if (!row.some((cell) => cell !== "" && cell != null)) return;
        const status = rowValue(headers, row, ["Status"]);
        const flags: string[] = [];
        const department = rowValue(headers, row, ["Dept.", "Department"]);
        const programme = rowValue(headers, row, ["Programme"]);
        const section = rowValue(headers, row, ["Section"]);
        const resourcePerson = rowValue(headers, row, ["Resource Person"]);

        if (department && !["Computing", "Non-Computing", "Visiting"].includes(department)) flags.push("Department spelling needs review");
        if (programme && !/^FA\d{2}-/.test(programme)) flags.push("Programme format needs review");
        if (section && !/^FA\d{2}-/.test(section) && !/^[A-Z](?:\+[A-Z])*$/.test(section)) flags.push("Section format needs review");
        if (resourcePerson && /\s{2,}|[^A-Za-z0-9&.' -]/.test(resourcePerson)) flags.push("Resource person spelling needs review");

        imported.push({
          id: crypto.randomUUID(),
          serial: Number(rowValue(headers, row, ["S#", "S# ", "S #"])) || 0,
          date: dateToIso(rawRowValue(headers, row, ["Date"])),
          department,
          courseTitle: rowValue(headers, row, ["Course Title"]),
          programme,
          section,
          resourcePerson,
          classTime: rowValue(headers, row, ["Class Time"]),
          lectureType: rowValue(headers, row, ["Lecture Type (Theory/Lab)", "Lecture Type"]),
          room: rowValue(headers, row, ["Room"]),
          status,
          remarks: rowValue(headers, row, ["Remarks"]),
          makeupDate: dateToIso(rawRowValue(headers, row, ["Make up Date"])),
          makeupTime: rowValue(headers, row, ["Time"]),
          makeupRooms: rowValue(headers, row, ["Rooms"]),
          makeupStatus: (() => {
            const value = rowValue(headers, row, ["Status"], 1);
            if (value.toLowerCase() === "held") return "Completed";
            if (value.toLowerCase() === "not held") return "Pending";
            return value;
          })(),
          sourceSheet: sheetName,
          sourceRow: index + 2,
          flags,
        });
      });
    }

    await db.excelRows.clear();
    await db.excelRows.bulkPut(imported);
    await db.committeeWorkbooks.put({
      id: committeeWorkbookId,
      fileName: file.name,
      data,
      updatedAt: new Date().toISOString(),
    });
    setRows(imported);
    setRecords(await fetchClassRecords());
    setWorkbookName(file.name);
    setMessage(`${imported.length} workbook rows imported. ${imported.filter((row) => row.flags.length).length} rows need review. The uploaded workbook is saved as the committee export template.`);
  }

  const visibleRows = useMemo(() => rows.filter((row) => {
    const byTeacher = !teacher || row.resourcePerson.toLowerCase().includes(teacher.toLowerCase());
    const byMakeup = !makeupStatus || row.makeupStatus === makeupStatus;
    const byFrom = !dateFrom || row.date >= dateFrom;
    const byTo = !dateTo || row.date <= dateTo;
    return byTeacher && byMakeup && byFrom && byTo;
  }), [rows, teacher, makeupStatus, dateFrom, dateTo]);

  const matchingRecords = useMemo(() => records.filter((record) => {
    const byTeacher = !teacher || `${record.teacherName} ${record.teacherCode}`.toLowerCase().includes(teacher.toLowerCase());
    const byMakeup = !makeupStatus || (record.makeupStatus || "Not Held") === makeupStatus;
    const byFrom = !dateFrom || record.date >= dateFrom;
    const byTo = !dateTo || record.date <= dateTo;
    return byTeacher && byMakeup && byFrom && byTo;
  }), [records, teacher, makeupStatus, dateFrom, dateTo]);

  function exportFilteredRows() {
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

  async function exportCommitteeWorkbook() {
    if (!workbookName) {
      setMessage("Upload the committee's official workbook before exporting.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      const template = await db.committeeWorkbooks.get(committeeWorkbookId);
      if (!template) throw new Error("The saved committee workbook is missing. Upload it again before exporting.");

      const workbook = XLSX.read(template.data, { type: "array", cellStyles: true });
      const sourceSheets = committeeSheets(workbook);
      const base = sourceSheets[0];
      if (!base) throw new Error("The saved workbook no longer contains a committee report sheet.");
      const { headers } = base;
      const column = {
        serial: findColumn(headers, ["S#", "S# ", "S #"]),
        date: findColumn(headers, ["Date"]),
        department: findColumn(headers, ["Dept.", "Department"]),
        course: findColumn(headers, ["Course Title", "Subject Name"]),
        programme: findColumn(headers, ["Programme"]),
        section: findColumn(headers, ["Section"]),
        teacher: findColumn(headers, ["Resource Person", "Teacher"]),
        classTime: findColumn(headers, ["Class Time"]),
        lectureType: findColumn(headers, ["Lecture Type (Theory/Lab)", "Lecture Type"]),
        room: findColumn(headers, ["Room"]),
        classStatus: findColumn(headers, ["Status"]),
        remarks: findColumn(headers, ["Remarks"]),
        makeupDate: findColumn(headers, ["Make up Date", "Makeup Date"]),
        makeupTime: findColumn(headers, ["Time", "Make up Time"]),
        makeupRoom: findColumn(headers, ["Rooms", "Makeup Room"]),
        makeupStatus: findColumn(headers, ["Status"], 1),
      };
      const requiredColumns = ["date", "course", "programme", "section", "teacher", "classTime", "classStatus", "remarks"] as const;
      const missingColumns = requiredColumns.filter((name) => column[name] < 0);
      if (missingColumns.length) {
        throw new Error(`The committee sheet is missing required columns: ${missingColumns.join(", ")}.`);
      }

      const recordKey = (record: ClassRecord) => {
        const programSection = programmeAndSection(record);
        const fields = [
          record.date,
          teacherKey(record.teacherName || record.teacherCode),
          record.subjectName || record.subjectCode,
          programSection.programme,
          programSection.section,
          record.slot.replace(/\s*(?:to|-)\s*/gi, "-"),
          roomKey(record.room),
        ];
        if (!fields[0] || !fields[1] || !fields[2] || !fields[5]) return "";
        return incidentKey(fields);
      };
      const rowKey = (row: unknown[]) => {
        const fields = [
          dateToIso(column.date < 0 ? "" : row[column.date]),
          column.teacher < 0 ? "" : teacherKey(row[column.teacher]),
          column.course < 0 ? "" : row[column.course],
          column.programme < 0 ? "" : row[column.programme],
          column.section < 0 ? "" : row[column.section],
          String(column.classTime < 0 ? "" : row[column.classTime]).replace(/\s*(?:to|-)\s*/gi, "-"),
          column.room < 0 ? "" : roomKey(row[column.room]),
        ];
        if (!fields[0] || !fields[1] || !fields[2] || !fields[5]) return "";
        return incidentKey(fields);
      };

      type ExistingRow = {
        values: unknown[];
        category: IncidentCategory;
      };
      const existingRows: ExistingRow[] = [];
      const existingByKey = new Map<string, ExistingRow>();

      for (const source of sourceSheets) {
        const sourceStatusColumn = findColumn(source.headers, ["Status"]);
        const sourceRemarksColumn = findColumn(source.headers, ["Remarks"]);
        for (let sourceRow = source.headerRow + 1; sourceRow < source.rows.length; sourceRow += 1) {
          const row = source.rows[sourceRow];
          if (!row.some((cell) => cell !== "" && cell != null)) continue;

          const occurrences = new Map<string, number>();
          const values = headers.map((header) => {
            const headerName = normalized(header);
            const occurrence = occurrences.get(headerName) || 0;
            occurrences.set(headerName, occurrence + 1);
            const sourceColumn = findColumn(source.headers, [String(header)], occurrence);
            return sourceColumn < 0 ? "" : row[sourceColumn] ?? "";
          });
          const entry: ExistingRow = {
            values,
            category: categoryForWorkbookRow(
              sourceStatusColumn < 0 ? "" : row[sourceStatusColumn],
              sourceRemarksColumn < 0 ? "" : row[sourceRemarksColumn],
            ),
          };
          existingRows.push(entry);
          const key = rowKey(values);
          if (key && !existingByKey.has(key)) existingByKey.set(key, entry);
        }
      }

      const recordValues = (record: ClassRecord, serial: number) => {
        const { programme, section } = programmeAndSection(record);
        const values: unknown[] = new Array(headers.length).fill("");
        const set = (index: number, value: string | number) => {
          if (index >= 0) values[index] = value;
        };
        set(column.serial, serial);
        set(column.date, toExcelDate(record.date));
        set(column.department, record.department);
        set(column.course, record.subjectName || record.subjectCode);
        set(column.programme, programme);
        set(column.section, section);
        set(column.teacher, record.teacherName || record.teacherCode);
        set(column.classTime, record.slot);
        set(column.lectureType, record.lectureType === "Lecture" ? "Theory" : record.lectureType);
        set(column.room, record.room);
        set(column.classStatus, excelClassStatus(record.status));
        set(column.remarks, excelRemark(record));
        set(column.makeupDate, toExcelDate(record.makeupDate || ""));
        set(column.makeupTime, record.makeupTime || "");
        set(column.makeupRoom, record.makeupRoom || "");
        set(column.makeupStatus, record.makeupStatus === "Completed"
          ? "Held"
          : record.makeupStatus === "Cancelled"
            ? "Cancelled"
            : "Not Held");
        return values;
      };

      let nextSerial = existingRows.reduce((max, row) => {
        const value = column.serial < 0 ? 0 : Number(row.values[column.serial]) || 0;
        return Math.max(max, value);
      }, 0);
      const addedRows: ExistingRow[] = [];
      const processedKeys = new Set<string>();

      for (const record of matchingRecords) {
        const key = recordKey(record);
        if (key && processedKeys.has(key)) continue;
        if (key) processedKeys.add(key);

        const existing = key ? existingByKey.get(key) : undefined;
        const category = categoryForStatus(record.status);
        if (existing) {
          existing.values[column.classStatus] = excelClassStatus(record.status);
          existing.values[column.remarks] = excelRemark(record);
          existing.category = category;
          continue;
        }

        nextSerial += 1;
        addedRows.push({
          values: recordValues(record, nextSerial),
          category,
        });
      }

      const outputSheetNames: IncidentCategory[] = ["Absent", "Late", "Others"];
      const sourceSheetNames = new Set(sourceSheets.map((source) => source.name));
      const unrelatedSheetNames = workbook.SheetNames.filter((name) => !sourceSheetNames.has(name));
      const collisions = unrelatedSheetNames.filter((name) => outputSheetNames.includes(name as IncidentCategory));
      if (collisions.length) {
        throw new Error(`Cannot create the report tabs because these non-report tabs already use their names: ${collisions.join(", ")}.`);
      }

      const baseRows = base.rows;
      const baseLastDataRow = baseRows.reduce((last, row, index) =>
        index > base.headerRow && row.some((cell) => cell !== "" && cell != null) ? index : last, base.headerRow);
      const baseStyleRow = baseLastDataRow > base.headerRow ? baseLastDataRow : base.headerRow;
      const copyCellFormats = (sourceSheet: XLSX.WorkSheet, sourceRow: number, targetSheet: XLSX.WorkSheet, targetRow: number) => {
        for (let colIndex = 0; colIndex < headers.length; colIndex += 1) {
          const sourceCell = sourceSheet[XLSX.utils.encode_cell({ r: sourceRow, c: colIndex })];
          const targetCell = targetSheet[XLSX.utils.encode_cell({ r: targetRow, c: colIndex })];
          if (!sourceCell || !targetCell) continue;
          if (sourceCell.s) targetCell.s = sourceCell.s;
          if (sourceCell.z) targetCell.z = sourceCell.z;
        }
      };

      for (const name of sourceSheetNames) delete workbook.Sheets[name];

      for (const category of outputSheetNames) {
        const categorizedRows = [
          ...existingRows.filter((row) => row.category === category),
          ...addedRows.filter((row) => row.category === category),
        ];
        const outputSheet = XLSX.utils.aoa_to_sheet([
          headers,
          ...categorizedRows.map((row) => row.values),
        ]);
        if (base.sheet["!cols"]) outputSheet["!cols"] = base.sheet["!cols"].map((col) => col ? { ...col } : col);
        copyCellFormats(base.sheet, base.headerRow, outputSheet, 0);
        categorizedRows.forEach((_, rowIndex) => {
          copyCellFormats(base.sheet, baseStyleRow, outputSheet, rowIndex + 1);
        });
        workbook.Sheets[category] = outputSheet;
      }

      workbook.SheetNames = [...outputSheetNames, ...unrelatedSheetNames];
      const categoryCounts = outputSheetNames.map((category) =>
        `${category}: ${existingRows.filter((row) => row.category === category).length + addedRows.filter((row) => row.category === category).length}`,
      );
      const outputName = template.fileName.replace(/(?:-updated)?\.(xlsx|xls)$/i, "-updated.xlsx");
      const outputData = XLSX.write(workbook, { bookType: "xlsx", type: "array", cellStyles: true }) as ArrayBuffer;
      await db.committeeWorkbooks.put({
        ...template,
        fileName: outputName,
        data: outputData,
        updatedAt: new Date().toISOString(),
      });
      setWorkbookName(outputName);
      XLSX.writeFile(workbook, outputName, { bookType: "xlsx", cellStyles: true });
      setMessage(`Exported the workbook with separate tabs — ${categoryCounts.join(", ")}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not export the committee workbook.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="excel-page">
      <header className="excel-header">
        <a className="excel-back" href="/monitor" aria-label="Back to monitor"><ArrowLeft size={20} /></a>
        <div><p className="eyebrow">Committee records</p><h1>Teacher incident workbook</h1></div>
        <div className="excel-header-actions">
          <button className="excel-export" onClick={exportFilteredRows}><Download size={17} /> Export rows</button>
          <button className="excel-export" onClick={exportCommitteeWorkbook} disabled={busy || !workbookName}>
            <Download size={17} /> {busy ? "Preparing" : "Committee export"}
          </button>
        </div>
      </header>

      <section className="excel-actions">
        <label className="excel-upload">
          <Upload size={18} /> Choose workbook
          <input type="file" accept=".xlsx,.xls" onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importWorkbook(file).catch((error: unknown) => {
              setMessage(error instanceof Error ? error.message : "Could not import the committee workbook.");
            });
          }} />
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
        <div className="committee-workbook-status">
          {workbookName ? `Committee workbook: ${workbookName}` : "Upload the official committee workbook to enable committee export."}
          <span>{matchingRecords.length} matching monitoring records</span>
        </div>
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
