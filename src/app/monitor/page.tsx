"use client";

import PageHeader from "@/app/PageHeader";

import { useEffect, useMemo, useState } from "react";
import { Check, Clock3, Copy, RotateCcw, Search } from "lucide-react";
import { db, type ClassRecord, type MonitoringStatus } from "@/lib/db";
import { getSyncSummary, queueClassRecord, syncNow } from "@/lib/sync";
import { getAppSession, homePathForRole, type AppSession } from "@/lib/auth";
import { fetchClassRecords, fetchTimetableClassesForDate, stableClassRecordId } from "@/lib/cloud";

import { campusDate, currentSlot, standardSlots, locationFor, key, minutes } from "@/lib/academic";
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
  const reason =
    record.status === "Present"
      ? "Present"
      : record.status === "Late"
        ? `Late${record.lateTime ? ` at ${record.lateTime}` : ""}`
        : record.status === "Absent"
          ? record.reason || "Absent"
          : "Not checked";

  return `*Class Monitoring Report:*\n*Date:* ${displayDate(record.date)}\n*Resource Person:* ${record.teacherCode}\n*Department:* ${record.department}\nSubject NAME : ${record.subjectCode}\nSECTION: ${record.section}\nPROGRAM: ${record.programme}\n*Room:* ${record.room}\n*Time Slot:* ${record.slot}\n*Lecture Type:* ${record.lectureType}\n*Reason:* ${reason}\n*Reported By:* ${record.reportedBy}`;
}

export default function MonitorPage() {
  const [date, setDate] = useState(() => campusDate());
  const [slot, setSlot] = useState(() => currentSlot(standardSlots) || standardSlots[0]);
  const [filters, setFilters] = useState({ building: "", department: "", teacherCode: "", room: "" });
  const [unchecked, setUnchecked] = useState(false);
  const [records, setRecords] = useState<ClassRecord[]>([]);
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [lastRecord, setLastRecord] = useState<ClassRecord | null>(null);
  const [pendingSync, setPendingSync] = useState(0);
  const [session, setSession] = useState<AppSession | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const slots = [...new Set([...standardSlots, ...records.map((r) => r.slot)])].sort(
    (a, b) => minutes(a.split("-")[0]) - minutes(b.split("-")[0]),
  );
  useEffect(() => {
    if (!session) return;
    const flush = () => {
      if (navigator.onLine)
        void syncNow()
          .then(refreshSync)
          .catch(() => setErrorMessage("Sync failed. Your changes remain on this device."));
    };
    window.addEventListener("online", flush);
    const timer = setTimeout(flush, 1300);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", flush);
    };
  }, [records, session]);
  useEffect(() => {
    setLastRecord(null);
    setRecords([]);
    setErrorMessage("");
    let active = true;
    void (async () => {
      try {
        const currentSession = await getAppSession();
        if (!currentSession) {
          window.location.replace("/login");
          return;
        }
        if (currentSession.role !== "admin" && !currentSession.roles.includes("monitor")) {
          window.location.replace(homePathForRole(currentSession.role));
          return;
        }
        if (!active) return;
        setSession(currentSession);
        setFilters((f) => ({ ...f, building: currentSession.building, department: currentSession.department }));
        await loadRecords(currentSession, true, () => active);
        await refreshSync();
      } catch (error) {
        if (active) setErrorMessage(error instanceof Error ? error.message : "Could not load monitoring data.");
      }
    })();
    return () => {
      active = false;
    };
  }, [date]);

  async function refreshSync() {
    const summary = await getSyncSummary();
    setPendingSync(summary.pending);
    if (summary.error) setErrorMessage(summary.error);
  }

  async function loadRecords(currentSession: AppSession, flushPending = true, active = () => true) {
    if (flushPending) await syncNow();
    const timetableClasses = await fetchTimetableClassesForDate(date);

    if (!timetableClasses.length) {
      if (active()) setRecords([]);
      return;
    }

    const [remoteRecords, stored] = await Promise.all([
      fetchClassRecords(date),
      db.syncOutbox
        .filter(
          (i) =>
            i.entity === "classRecord" &&
            (!i.ownerId || i.ownerId === currentSession.id) &&
            (i.payload as ClassRecord).date === date,
        )
        .toArray()
        .then((items) => items.map((i) => i.payload as ClassRecord)),
    ]);
    const classKey = key;
    const recordsForDate = await Promise.all(
      timetableClasses.map(async (item) => {
        const key = classKey(item);
        const remote = remoteRecords.find((record) => classKey(record) === key);
        const local = stored.find((record) => classKey(record) === key);
        if (local?.syncState === "pending" && (!remote || local.updatedAt > remote.updatedAt)) return local;
        if (remote) return remote;
        if (local?.syncState === "conflict") return local;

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
          status: "Unchecked" as MonitoringStatus,
          reason: "",
          remarks: "",
          lateTime: "",
          reportedBy: currentSession.name,
          updatedAt: new Date().toISOString(),
        };
      }),
    );

    if (active()) {
      setRecords(recordsForDate);
      if (flushPending) {
        const current = currentSlot(recordsForDate.map((r) => r.slot));
        if (current) setSlot(current);
      }
    }
  }

  async function updateRecord(id: string, patch: Partial<ClassRecord>) {
    const current = records.find((record) => record.id === id);
    if (!current) return;
    setLastRecord(current);
    const updated = {
      ...current,
      ...patch,
      reportedBy: session?.name || current.reportedBy,
      updatedAt: new Date().toISOString(),
    };
    if (!session) return;
    await queueClassRecord(updated, session.id);
    await refreshSync();
    setRecords((items) => items.map((item) => (item.id === id ? updated : item)));
  }

  async function markAllPresent() {
    for (const record of visibleRecords.filter((r) => r.status === "Unchecked")) {
      await updateRecord(record.id, { status: "Present", reason: "", lateTime: "" });
    }
  }

  async function runSync() {
    setErrorMessage("");
    await syncNow();
    await refreshSync();
    if (session) await loadRecords(session, false);
  }

  async function undo() {
    if (!lastRecord || !session) return;
    await queueClassRecord(
      { ...lastRecord, reportedBy: session.name, updatedAt: new Date().toISOString() },
      session.id,
    );
    await refreshSync();
    setRecords((items) => items.map((item) => (item.id === lastRecord.id ? lastRecord : item)));
    setLastRecord(null);
  }

  async function copyReport(record: ClassRecord) {
    await navigator.clipboard.writeText(reportFor(record));
    setCopiedId(record.id);
    window.setTimeout(() => setCopiedId(""), 1600);
  }

  const facet = (r: ClassRecord, f: keyof typeof filters) =>
    f === "building" ? locationFor(r.room).building : r[f];
  const area = (r: ClassRecord) => {
    const { building, floor } = locationFor(r.room);
    return [building, floor].filter(Boolean).join(" · ");
  };
  const visibleRecords = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return records
      .filter((record) => record.slot === slot)
      .filter(
        (r) =>
          (!unchecked || r.status === "Unchecked") &&
          (Object.keys(filters) as (keyof typeof filters)[]).every(
            (k) => !filters[k] || facet(r, k) === filters[k],
          ),
      )
      .sort((a, b) => (area(a) + a.room).localeCompare(area(b) + b.room, undefined, { numeric: true }))
      .filter(
        (record) =>
          !needle ||
          [
            record.teacherCode,
            record.teacherName,
            record.room,
            record.section,
            record.subjectName,
            record.subjectCode,
          ].some((value) => value.toLowerCase().includes(needle)),
      );
  }, [records, slot, search, filters, unchecked]);

  const pendingCount = visibleRecords.filter((record) => record.status === "Unchecked").length;
  return (
    <main className="monitor-page">
      <PageHeader title={displayDate(date)} portal="Teacher monitoring">
        <div className="sync-actions">
          <button className="sync-now" onClick={() => runSync().catch((e) => setErrorMessage(e.message))}>
            Sync now
          </button>
          <span className={pendingSync ? "sync-pending" : "sync-clear"}>
            {pendingSync ? `${pendingSync} pending` : "Local / synced"}
          </span>
          <button className="undo-button" onClick={undo} disabled={!lastRecord}>
            <RotateCcw size={17} /> Undo
          </button>
          <button className="sync-now" onClick={markAllPresent}>
            Mark unchecked present
          </button>
        </div>
      </PageHeader>

      <section className="monitor-controls">
        <div className="date-nav">
          <button onClick={() => setDate((value) => shiftDate(value, -1))}>Previous</button>
          <input
            aria-label="Monitoring date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <button onClick={() => setDate((value) => shiftDate(value, 1))}>Next</button>
        </div>
        <label className="search-box">
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Teacher, room or section"
          />
        </label>
      </section>

      <div className="tools monitor-filters">
        {(Object.keys(filters) as (keyof typeof filters)[]).map((f) => (
          <select
            aria-label={f}
            key={f}
            value={filters[f]}
            onChange={(e) => setFilters({ ...filters, [f]: e.target.value })}
          >
            <option value="">All {f === "teacherCode" ? "teachers" : f + "s"}</option>
            {[...new Set([...records.map((r) => facet(r, f)), filters[f]])]
              .filter(Boolean)
              .sort()
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        ))}
        <button aria-pressed={unchecked} onClick={() => setUnchecked(!unchecked)}>
          Unchecked only
        </button>
        <button
          onClick={() => {
            setFilters({ building: "", department: "", teacherCode: "", room: "" });
            setSearch("");
            setUnchecked(false);
          }}
        >
          Reset
        </button>
        <button
          onClick={() => {
            setDate(campusDate());
            setSlot(currentSlot(slots) || slots[0]);
          }}
        >
          Now
        </button>
      </div>
      <nav className="slot-strip" aria-label="Time slots">
        {slots.map((item) => (
          <button
            key={item}
            aria-pressed={slot === item}
            className={slot === item ? "active" : ""}
            onClick={() => setSlot(item)}
          >
            {item}
          </button>
        ))}
      </nav>

      <section className="class-list">
        {errorMessage && <p className="excel-message">{errorMessage}</p>}
        <div className="list-summary">
          <span>{visibleRecords.length} classes</span>
          <span>{pendingCount} unchecked</span>
        </div>

        <progress
          aria-label="Checked classes"
          max={visibleRecords.length || 1}
          value={visibleRecords.length - pendingCount}
        />
        {visibleRecords.map((record, i) => (
          <div key={record.id}>
            {(!i || area(visibleRecords[i - 1]) !== area(record)) && <h3>{area(record)}</h3>}
            <article key={record.id} className={`class-card ${record.status.toLowerCase()}`}>
              <div className="class-main">
                <div className="class-heading">
                  <span className="subject-code">{record.subjectCode}</span>
                  <span className={`status-badge ${record.status.toLowerCase()}`}>{record.status}</span>
                </div>
                <h2>{record.subjectName}</h2>
                <p>{record.section}</p>
                <div className="class-meta">
                  <span>
                    {record.teacherCode} {record.teacherName}
                  </span>
                  <span>{record.department}</span>
                  <span>{record.room}</span>
                  <span>{record.lectureType}</span>
                </div>
              </div>

              <div className="action-area">
                <div className="status-actions">
                  <button
                    className="present"
                    onClick={() => updateRecord(record.id, { status: "Present", reason: "", lateTime: "" })}
                  >
                    <Check size={17} /> Present
                  </button>
                  <button
                    className="absent"
                    onClick={() => updateRecord(record.id, { status: "Absent", lateTime: "" })}
                  >
                    Absent
                  </button>
                  <button className="late" onClick={() => updateRecord(record.id, { status: "Late" })}>
                    <Clock3 size={17} /> Late
                  </button>
                </div>

                {record.status === "Absent" && (
                  <>
                    <select
                      value={record.reason}
                      onChange={(event) => updateRecord(record.id, { reason: event.target.value })}
                    >
                      <option value="">Reason required</option>
                      <option>Absent</option>
                      <option>On leave</option>
                      <option>Official duty</option>
                      <option>Substitute unavailable</option>
                      <option>Class cancelled</option>
                      <option>Other</option>
                    </select>
                    <div className="quick-makeup">
                      <input
                        type="date"
                        value={record.makeupDate || ""}
                        onChange={(event) =>
                          updateRecord(record.id, { makeupDate: event.target.value, makeupStatus: "Pending" })
                        }
                        aria-label="Makeup date"
                      />
                      <input
                        type="time"
                        value={record.makeupTime || ""}
                        onChange={(event) => updateRecord(record.id, { makeupTime: event.target.value })}
                        aria-label="Makeup time"
                      />
                      <input
                        value={record.makeupRoom || ""}
                        onChange={(event) => updateRecord(record.id, { makeupRoom: event.target.value })}
                        placeholder="Makeup room"
                        aria-label="Makeup room"
                      />
                    </div>
                  </>
                )}

                {record.status === "Late" && (
                  <label className="late-input">
                    Arrival time
                    <input
                      type="time"
                      value={record.lateTime}
                      onChange={(event) => updateRecord(record.id, { lateTime: event.target.value })}
                    />
                  </label>
                )}

                {record.status !== "Unchecked" && (
                  <button
                    className="copy-button"
                    onClick={() => updateRecord(record.id, { status: "Unchecked", reason: "", lateTime: "" })}
                  >
                    Reset attendance
                  </button>
                )}
                <input
                  className="remarks"
                  value={record.remarks}
                  onChange={(event) => updateRecord(record.id, { remarks: event.target.value })}
                  placeholder="Optional remarks"
                />

                <button className="copy-button" onClick={() => copyReport(record)}>
                  {copiedId === record.id ? <Check size={16} /> : <Copy size={16} />}
                  {copiedId === record.id ? "Copied" : "Copy report"}
                </button>
              </div>
            </article>
          </div>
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
