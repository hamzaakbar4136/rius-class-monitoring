"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Clock3, Copy, RotateCcw, Search } from "lucide-react";
import { db, type ClassRecord, type MonitoringStatus } from "@/lib/db";
import { getSyncSummary, queueClassRecord, syncNow } from "@/lib/sync";
import { getAppSession, homePathForRole, signOut, type AppSession } from "@/lib/auth";
import { fetchClassRecords, fetchTimetableClassesForDate, stableClassRecordId } from "@/lib/cloud";

const slots = ["8:30-9:30", "9:30-10:30", "10:30-11:30", "11:30-12:30", "12:30-13:30", "14:00-15:00", "15:00-16:00"];

const demoClasses: Omit<ClassRecord, "id" | "date" | "status" | "reason" | "remarks" | "lateTime" | "reportedBy" | "updatedAt">[] = [
  { slot: "10:30-11:30", subjectName: "Fundamentals of English", subjectCode: "FE", teacherCode: "MriaFhm", teacherName: "Mriam Fahim", department: "Computing", programme: "FA26-G&V / FA26-BSIT-B", section: "FA26-G&V / FA26-BSIT-B", room: "G06", lectureType: "Lecture" },
  { slot: "10:30-11:30", subjectName: "Data Structures & Algorithms", subjectCode: "DSA", teacherCode: "MriaFhm", teacherName: "Mriam Fahim", department: "Computing", programme: "FA26-BSCS-A", section: "FA26-BSCS-A", room: "B11", lectureType: "Lecture" },
  { slot: "11:30-12:30", subjectName: "Artificial Intelligence", subjectCode: "AI", teacherCode: "AliNvr", teacherName: "Ali Naveed", department: "Computing", programme: "FA26-BSAI-A", section: "FA26-BSAI-A", room: "F-205", lectureType: "Lab" },
];

function todayString() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDate(dateString: string) {
  const date = new Date(`${dateString}T12:00:00`);
  return `${String(date.getDate()).padStart(2, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getFullYear()).slice(-2)} ${date.toLocaleDateString("en-US", { weekday: "long" })}`;
}

function shiftDate(dateString: string, offset: number) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + offset);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function reportFor(record: ClassRecord) {
  const reason = record.status === "Present"
    ? "Present"
    : record.status === "Late"
      ? `Late${record.lateTime ? ` at ${record.lateTime}` : ""}`
      : record.status === "Absent"
        ? record.reason || "Absent"
        : "Not checked";

  return `*Class Monitoring Report:*\n*Date:* ${displayDate(record.date)}\n*Resource Person:* ${record.teacherCode}\n*Department:* ${record.department}\nSubject NAME : ${record.subjectCode}\nSECTION: ${record.section}\nPROGRAM: ${record.programme}\n*Room:* ${record.room}\n*Time Slot:* ${record.slot}\n*Lecture Type:* ${record.lectureType}\n*Reason:* ${reason}\n*Reported By:* ${record.reportedBy}`;
}

export default function MonitorPage() {
  const [date, setDate] = useState(todayString());
  const [slot, setSlot] = useState(slots[2]);
  const [records, setRecords] = useState<ClassRecord[]>([]);
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [lastRecord, setLastRecord] = useState<ClassRecord | null>(null);
  const [pendingSync, setPendingSync] = useState(0);
  const [session, setSession] = useState<AppSession | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const currentSession = await getAppSession();
        if (!currentSession) {
          window.location.replace("/login");
          return;
        }
        if (currentSession.role !== "monitor") {
          window.location.replace(homePathForRole(currentSession.role));
          return;
        }
        if (!active) return;
        setSession(currentSession);
        await loadRecords(currentSession);
        await refreshSync();
      } catch (error) {
        if (active) setErrorMessage(error instanceof Error ? error.message : "Could not load monitoring data.");
      }
    })();
    return () => { active = false; };
  }, [date]);

  async function refreshSync() {
    const summary = await getSyncSummary();
    setPendingSync(summary.pending);
  }

  async function loadRecords(currentSession: AppSession, flushPending = true) {
    if (flushPending) await syncNow();
    const timetableClasses = await fetchTimetableClassesForDate(date);

    if (!timetableClasses.length) {
      setRecords([]);
      return;
    }

    const [remoteRecords, stored] = await Promise.all([
      fetchClassRecords(date),
      db.classRecords.where("date").equals(date).toArray(),
    ]);
    const classKey = (record: Pick<ClassRecord, "slot" | "room" | "section" | "subjectCode">) =>
      `${record.slot}|${record.room}|${record.section}|${record.subjectCode}`;
    const recordsForDate = await Promise.all(timetableClasses.map(async (item) => {
      const key = classKey(item);
      const remote = remoteRecords.find((record) => classKey(record) === key);
      const local = stored.find((record) => classKey(record) === key);
      if (local?.syncState === "pending" && (!remote || local.updatedAt > remote.updatedAt)) return local;
      if (remote) return remote;
      if (local) return local;

      return {
        id: await stableClassRecordId(date, item),
        date,
        slot: item.slot,
        subjectName: item.subjectName,
        subjectCode: item.subjectCode,
        teacherCode: item.teacherCode,
        teacherName: item.teacherName,
        department: item.department,
        programme: item.programme,
        section: item.section,
        room: item.room,
        lectureType: item.lectureType,
        status: "Present" as MonitoringStatus,
        reason: "",
        remarks: "",
        lateTime: "",
        reportedBy: currentSession.name,
        updatedAt: new Date().toISOString(),
      };
    }));

    await db.classRecords.bulkPut(recordsForDate);
    setRecords(recordsForDate);
  }

  async function updateRecord(id: string, patch: Partial<ClassRecord>) {
    const current = records.find((record) => record.id === id);
    if (!current) return;
    setLastRecord(current);
    const updated = { ...current, ...patch, updatedAt: new Date().toISOString() };
    await queueClassRecord(updated);
    await refreshSync();
    setRecords((items) => items.map((item) => item.id === id ? updated : item));
  }

  async function markAllPresent() {
    for (const record of visibleRecords) {
      await updateRecord(record.id, { status: "Present", reason: "", lateTime: "" });
    }
  }

  async function runSync() {
    await syncNow();
    await refreshSync();
    if (session) await loadRecords(session, false);
  }

  async function undo() {
    if (!lastRecord) return;
    await queueClassRecord(lastRecord);
    await refreshSync();
    setRecords((items) => items.map((item) => item.id === lastRecord.id ? lastRecord : item));
    setLastRecord(null);
  }

  async function copyReport(record: ClassRecord) {
    await navigator.clipboard.writeText(reportFor(record));
    setCopiedId(record.id);
    window.setTimeout(() => setCopiedId(""), 1600);
  }

  const visibleRecords = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return records
      .filter((record) => record.slot === slot)
      .filter((record) => !needle || [record.teacherCode, record.teacherName, record.room, record.section, record.subjectName, record.subjectCode]
        .some((value) => value.toLowerCase().includes(needle)));
  }, [records, slot, search]);

  const pendingCount = visibleRecords.filter((record) => record.status === "Unchecked").length;
  return (
    <main className="monitor-page">
      <header className="monitor-header">
        <div>
          <p className="eyebrow">Teacher monitoring</p>
          <h1>{displayDate(date)}</h1>
        </div>
        <div className="sync-actions">
          <button className="sync-now" onClick={runSync}>Sync now</button>
          <span className={pendingSync ? "sync-pending" : "sync-clear"}>{pendingSync ? `${pendingSync} pending` : "Local / synced"}</span>
          <button className="undo-button" onClick={undo} disabled={!lastRecord}><RotateCcw size={17} /> Undo</button>
          <button className="sync-now" onClick={markAllPresent}>Mark visible present</button>
          <button className="sync-now" onClick={() => { void signOut().then(() => window.location.replace("/login")).catch((error: unknown) => setErrorMessage(error instanceof Error ? error.message : "Could not sign out.")); }}>Sign out</button>
        </div>
      </header>

      <section className="monitor-controls">
        <div className="date-nav">
          <button onClick={() => setDate((value) => shiftDate(value, -1))}>Previous</button>
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          <button onClick={() => setDate((value) => shiftDate(value, 1))}>Next</button>
        </div>
        <label className="search-box">
          <Search size={17} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Teacher, room or section" />
        </label>
      </section>

      <nav className="slot-strip" aria-label="Time slots">
        {slots.map((item) => (
          <button key={item} className={slot === item ? "active" : ""} onClick={() => setSlot(item)}>{item}</button>
        ))}
      </nav>

      <section className="class-list">
        {errorMessage && <p className="excel-message">{errorMessage}</p>}
        <div className="list-summary">
          <span>{visibleRecords.length} classes</span>
          <span>{pendingCount} unchecked</span>
        </div>

        {visibleRecords.map((record) => (
          <article key={record.id} className={`class-card ${record.status.toLowerCase()}`}>
            <div className="class-main">
              <div className="class-heading">
                <span className="subject-code">{record.subjectCode}</span>
                <span className={`status-badge ${record.status.toLowerCase()}`}>{record.status}</span>
              </div>
              <h2>{record.subjectName}</h2>
              <p>{record.section}</p>
              <div className="class-meta">
                <span>{record.teacherCode}</span>
                <span>{record.room}</span>
                <span>{record.lectureType}</span>
              </div>
            </div>

            <div className="action-area">
              <div className="status-actions">
                <button className="present" onClick={() => updateRecord(record.id, { status: "Present", reason: "", lateTime: "" })}><Check size={17} /> Present</button>
                <button className="absent" onClick={() => updateRecord(record.id, { status: "Absent", lateTime: "" })}>Absent</button>
                <button className="late" onClick={() => updateRecord(record.id, { status: "Late" })}><Clock3 size={17} /> Late</button>
              </div>

              {record.status === "Absent" && (
                <>
                <select value={record.reason} onChange={(event) => updateRecord(record.id, { reason: event.target.value })}>
                  <option value="">Reason required</option>
                  <option>Absent</option>
                  <option>On leave</option>
                  <option>Official duty</option>
                  <option>Substitute unavailable</option>
                  <option>Class cancelled</option>
                  <option>Other</option>
                </select>
                <div className="quick-makeup">
                  <input type="date" value={record.makeupDate || ""} onChange={(event) => updateRecord(record.id, { makeupDate: event.target.value, makeupStatus: "Pending" })} aria-label="Makeup date" />
                  <input type="time" value={record.makeupTime || ""} onChange={(event) => updateRecord(record.id, { makeupTime: event.target.value })} aria-label="Makeup time" />
                  <input value={record.makeupRoom || ""} onChange={(event) => updateRecord(record.id, { makeupRoom: event.target.value })} placeholder="Makeup room" aria-label="Makeup room" />
                </div>
                </>
              )}

              {record.status === "Late" && (
                <label className="late-input">
                  Arrival time
                  <input type="time" value={record.lateTime} onChange={(event) => updateRecord(record.id, { lateTime: event.target.value })} />
                </label>
              )}

              <input className="remarks" value={record.remarks} onChange={(event) => updateRecord(record.id, { remarks: event.target.value })} placeholder="Optional remarks" />

              <button className="copy-button" onClick={() => copyReport(record)}>
                {copiedId === record.id ? <Check size={16} /> : <Copy size={16} />}
                {copiedId === record.id ? "Copied" : "Copy report"}
              </button>
            </div>
          </article>
        ))}

        {visibleRecords.length === 0 && (
          <div className="empty-classes">
            <h2>No classes in this view</h2>
            <p>Try another slot or clear the search.</p>
          </div>
        )}
      </section>
    </main>
  );
}
