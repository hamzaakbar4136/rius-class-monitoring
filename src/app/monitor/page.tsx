"use client";

import PageHeader from "@/app/PageHeader";

import { useEffect, useMemo, useState, useRef } from "react";
import { Check, Clock3, Copy, RotateCcw, Search } from "lucide-react";
import { db, type ClassRecord, type MonitoringStatus } from "@/lib/db";
import { getSyncSummary, submitAttendance, syncNow } from "@/lib/sync";
import { getAppSession, homePathForRole, type AppSession } from "@/lib/auth";
import { fetchClassRecords, fetchTimetableClassesForDate, stableClassRecordId } from "@/lib/cloud";

import { campusTime, campusDate, currentSlot, standardSlots, locationFor, key, minutes } from "@/lib/academic";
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

  const [drafts, setDrafts] = useState<Record<string, ClassRecord>>({});
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");
  const writes = useRef(Promise.resolve());
  const [writing, setWriting] = useState(0);
  const [storageError, setStorageError] = useState(false);
  function chooseDate(next: string) {
    if (!next || next === date) return;
    if (!navigator.onLine) {
      setNotice("Connect to load another date. You can still check this schedule.");
      return;
    }
    setDate(next);
  }
  function chooseSlot(next: string) {
    setSlot(next);
    setNotice("");
    setLastRecord(null);
  }
  const slots = [...new Set([...standardSlots, ...records.map((r) => r.slot)])].sort(
    (a, b) => minutes(a.split("-")[0]) - minutes(b.split("-")[0]),
  );
  useEffect(() => {
    if (!session) return;
    const flush = async () => {
      if (!navigator.onLine) return;
      try {
        await syncNow();
        const summary = await refreshSync();
        if (summary.synced && pendingSync) {
          setNotice("Submitted checks synced.");
          setErrorMessage("");
        }
      } catch {
        setErrorMessage("Sync failed. Submitted checks are still on this device.");
      }
    };
    window.addEventListener("online", flush);
    const retry = setInterval(() => {
      if (pendingSync) void flush();
    }, 30000);
    return () => {
      clearInterval(retry);
      window.removeEventListener("online", flush);
    };
  }, [session, pendingSync]);
  useEffect(() => {
    setDrafts({});
    setNotice("");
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
    return summary;
  }

  async function loadRecords(currentSession: AppSession, flushPending = true, active = () => true) {
    if (flushPending && navigator.onLine) await syncNow();
    const timetableClasses = await fetchTimetableClassesForDate(date);

    if (!timetableClasses.length) {
      if (active()) setRecords([]);
      return;
    }

    const [remoteRecords, localDrafts, stored] = await Promise.all([
      fetchClassRecords(date),
      db.drafts.where("[owner+date]").equals([currentSession.id, date]).toArray(),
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
      const restored = Object.fromEntries(localDrafts.map((d) => [d.record.id, d.record]));
      setDrafts(restored);
      setRecords(recordsForDate.map((r) => restored[r.id] || r));
      if (flushPending) {
        const current = currentSlot(recordsForDate.map((r) => r.slot));
        if (current) setSlot(current);
      }
    }
  }

  function change(items: ClassRecord[], patch: Partial<ClassRecord>, undoing = false) {
    if (!session || submitting || !items.length) return;
    const owner = session.id;
    const edits = items.map((r) => ({
      ...r,
      ...patch,
      reportedBy: session.name,
      updatedAt: new Date().toISOString(),
    }));
    const changed = Object.fromEntries(edits.map((r) => [r.id, r]));
    setLastRecord(undoing ? null : items[items.length - 1]);
    setNotice("");
    setRecords((old) => old.map((r) => changed[r.id] || r));
    setDrafts((old) => ({ ...old, ...changed }));
    setWriting((n) => n + 1);
    writes.current = writes.current
      .then(async () => {
        await db.drafts.bulkPut(
          edits.map((record) => ({ id: owner + ":" + record.id, owner, date: record.date, record })),
        );
      })
      .catch(() => {
        setStorageError(true);
        setErrorMessage("Cannot save drafts on this device. Free up browser storage and retry.");
      })
      .finally(() => setWriting((n) => n - 1));
  }
  function updateRecord(id: string, patch: Partial<ClassRecord>) {
    change(
      records.filter((r) => r.id === id),
      patch,
    );
  }
  function markAllPresent() {
    change(
      visibleRecords.filter((r) => r.status === "Unchecked"),
      { status: "Present", reason: "", lateTime: "" },
    );
  }
  function undo() {
    if (lastRecord) change([lastRecord], {}, true);
  }
  const selected = records.filter((r) => r.slot === slot && drafts[r.id]);
  async function submit() {
    if (!session || submitting) return;
    setSubmitting(true);
    setNotice("");
    setErrorMessage("");
    let queued = false;
    try {
      await writes.current;
      if (storageError) {
        await db.drafts.bulkPut(
          Object.values(drafts).map((record) => ({
            id: session.id + ":" + record.id,
            owner: session.id,
            date: record.date,
            record,
          })),
        );
        setStorageError(false);
      }
      if (selected.length) {
        await submitAttendance(selected, session.id);
        queued = true;
        setPendingSync((n) => n + selected.length);
        setDrafts((old) => {
          const next = { ...old };
          for (const r of selected) delete next[r.id];
          return next;
        });
        setLastRecord(null);
      }
      if (!navigator.onLine) {
        setNotice("Saved offline. Will sync when connected.");
        return;
      }
      await syncNow();
      const summary = await refreshSync();
      setNotice(summary.synced ? "Submitted and synced." : "Saved on this device. Sync pending.");
    } catch (e) {
      setErrorMessage(
        queued || !selected.length
          ? "Saved on this device. Sync failed. Retry when connected."
          : e instanceof Error
            ? e.message
            : "Could not save. Please retry.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function copyReport(record: ClassRecord) {
    await navigator.clipboard.writeText(reportFor(record));
    setCopiedId(record.id);
    window.setTimeout(() => setCopiedId(""), 1600);
  }

  const facet = (r: ClassRecord, f: keyof typeof filters) =>
    f === "building" ? locationFor(r.room).building : r[f];
  const visibleRecords = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return records
      .filter((record) => record.slot === slot)
      .filter(
        (r) =>
          (!unchecked || r.status === "Unchecked" || (drafts[r.id] && r.status === "Late")) &&
          (Object.keys(filters) as (keyof typeof filters)[]).every(
            (k) => !filters[k] || facet(r, k) === filters[k],
          ),
      )
      .sort((a, b) => a.room.localeCompare(b.room, undefined, { numeric: true }))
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
  }, [records, slot, search, filters, unchecked, drafts]);

  const pendingCount = visibleRecords.filter((record) => record.status === "Unchecked").length;
  return (
    <main className="monitor-page">
      <PageHeader title={displayDate(date)} portal="Teacher monitoring">
        <div className="sync-actions">
          <span className={pendingSync ? "sync-pending" : "sync-clear"}>
            {pendingSync
              ? `${pendingSync} pending`
              : Object.keys(drafts).length
                ? `${Object.keys(drafts).length} drafts`
                : "No pending uploads"}
          </span>
          <button className="undo-button" onClick={undo} disabled={!lastRecord || submitting}>
            <RotateCcw size={17} /> Undo
          </button>
          <button className="sync-now" disabled={submitting || !pendingCount} onClick={markAllPresent}>
            Mark unchecked present
          </button>
        </div>
      </PageHeader>

      <fieldset className="check-controls" disabled={submitting || writing > 0 || storageError}>
        <section className="monitor-controls">
          <div className="date-nav">
            <button onClick={() => chooseDate(shiftDate(date, -1))}>Previous</button>
            <input
              aria-label="Monitoring date"
              type="date"
              value={date}
              onChange={(event) => chooseDate(event.target.value)}
            />
            <button onClick={() => chooseDate(shiftDate(date, 1))}>Next</button>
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
              chooseSlot(currentSlot(slots) || slots[0]);
              chooseDate(campusDate());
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
              onClick={() => chooseSlot(item)}
            >
              {item}
              {Object.values(drafts).some((d) => d.slot === item) && <small> · Draft</small>}
            </button>
          ))}
        </nav>
      </fieldset>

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
        {visibleRecords.map((record) => (
          <div key={record.id}>
            <article key={record.id} className={`class-card ${record.status.toLowerCase()}`}>
              <div className="class-main">
                <div className="class-heading">
                  {drafts[record.id] && <small>Draft</small>}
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

              <fieldset disabled={submitting} className="action-area check-controls">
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
                  <button
                    className="late"
                    onClick={() =>
                      updateRecord(record.id, {
                        status: "Late",
                        reason: "",
                        lateTime: record.status === "Late" && record.lateTime ? record.lateTime : campusTime(),
                      })
                    }
                  >
                    <Clock3 size={17} /> Late
                  </button>
                </div>

                {record.status === "Absent" && (
                  <>
                    <select
                      value={record.reason}
                      onChange={(event) => updateRecord(record.id, { reason: event.target.value })}
                    >
                      <option value="">Reason (optional)</option>
                      <option>Absent</option>
                      <option>On leave</option>
                      <option>Official duty</option>
                      <option>Substitute unavailable</option>
                      <option>Class cancelled</option>
                      <option>Other</option>
                    </select>
                    <small>{record.makeupDate&&record.makeupRoom
 ? ["Makeup",record.makeupDate,record.makeupTime,record.makeupRoom,record.makeupStatus].filter(Boolean).join(" · ")
 : "Makeup details are added after approval."}</small>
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
              </fieldset>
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
      <div className="submit-checks">
        <div role="status">
          <strong>
            {slot} · {selected.length} changed
          </strong>
          <small>
            {writing
              ? "Saving drafts…"
              : storageError
                ? "Draft storage failed"
                : notice ||
                  (selected.length
                    ? "Submit all changes in this slot, including filtered classes."
                    : pendingSync
                      ? pendingSync + " pending upload"
                      : "Choose attendance to begin.")}
          </small>
          {Object.keys(drafts).length > selected.length && (
            <small>{Object.keys(drafts).length - selected.length} drafts in other slots</small>
          )}
        </div>
        <button
          className="primary"
          disabled={!session || submitting || writing > 0 || (!selected.length && !pendingSync && !storageError)}
          onClick={submit}
        >
          {submitting
            ? "Saving…"
            : selected.length
              ? "Submit"
              : storageError
                ? "Retry save"
                : pendingSync
                  ? "Retry sync"
                  : "Submit"}
        </button>
      </div>
    </main>
  );
}
