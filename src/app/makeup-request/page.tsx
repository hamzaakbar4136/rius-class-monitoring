"use client";

import PageHeader from "@/app/PageHeader";

import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { getAppSession, homePathForRole, type AppSession } from "@/lib/auth";
import { campusDate as todayString, standardSlots as slots } from "@/lib/academic";
import {
  fetchMyAbsences,
  type Absence,
  fetchMakeupRequests,
  getAvailableRooms,
  submitMakeupRequest,
  type MakeupRequest,
} from "@/lib/makeup";

function displayDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString();
}

export default function MakeupRequestPage() {
  const [session, setSession] = useState<AppSession | null>(null);
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [source, setSource] = useState<Absence | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [lastUpdated, setLastUpdated] = useState("");
  const [syncError, setSyncError] = useState("");
  const [requests, setRequests] = useState<MakeupRequest[]>([]);
  const [subjectName, setSubjectName] = useState("");
  const [section, setSection] = useState("");
  const [originalClassDate, setOriginalClassDate] = useState(todayString());
  const [requestedDate, setRequestedDate] = useState(todayString());
  const [requestedSlot, setRequestedSlot] = useState(slots[2]);
  const [preferredRoom, setPreferredRoom] = useState("");
  const [reason, setReason] = useState("");
  const [availableRooms, setAvailableRooms] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const currentSession = await getAppSession();
        if (!currentSession) {
          window.location.replace("/login");
          return;
        }
        if (!currentSession.roles.includes("teacher")) {
          window.location.replace(homePathForRole(currentSession.role));
          return;
        }
        if (!active) return;
        setSession(currentSession);
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Could not load makeup requests.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true,
      loading = false;
    const load = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const [missed, history] = await Promise.allSettled([fetchMyAbsences(), fetchMakeupRequests(session.id)]);
        if (active) {
          if (history.status === "fulfilled") setRequests(history.value);
          if (missed.status === "rejected" || history.status === "rejected") {
            setAbsences([]);
            setLastUpdated("");
            setSyncError("Attendance could not be refreshed. You can still use New request.");
            return;
          }
          setAbsences(missed.value);
          setLastUpdated(new Date().toLocaleTimeString());
          setSyncError("");
        }
      } catch (e) {
        if (active) setSyncError(e instanceof Error ? e.message : "Unable to refresh classes.");
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = setInterval(load, 15000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
    };
  }, [session, refresh]);
  function startRequest(row: Absence | null) {
    setSource(row);
    setSubjectName(row?.subject || "");
    setSection(row?.section || "");
    setOriginalClassDate(row?.missed_date || todayString());
    setReason("");
    setMessage("");
    setRequestedDate(todayString());
    setRequestedSlot(slots[2]);
    document.getElementById("request-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function stateFor(row: Absence) {
    const link = requests.find((r) => r.sourceId === row.id && r.status !== "rejected");
    return (
      link?.status || (["Completed", "Cancelled"].includes(row.makeup_status || "") ? row.makeup_status : null)
    );
  }
  const stale = source && (!absences.some((a) => a.id === source.id) || stateFor(source));
  useEffect(() => {
    let active = true;
    setAvailableRooms([]);
    setPreferredRoom("");
    if (!session) return;
    void getAvailableRooms(requestedDate, requestedSlot)
      .then((rooms) => {
        if (!active) return;
        setAvailableRooms(rooms);
        setPreferredRoom(rooms[0] || "");
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Could not check room availability.");
      });
    return () => {
      active = false;
    };
  }, [session, requestedDate, requestedSlot]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!preferredRoom) {
      setMessage("No available room is selected for this date and time.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      const created = await submitMakeupRequest({
        sourceId: source?.id,
        subjectName,
        section,
        originalClassDate,
        requestedDate,
        requestedSlot,
        preferredRoom,
        reason,
      });
      setRequests((old) => [created, ...old.filter((r) => r.id !== created.id)]);
      setSource(null);
      setOriginalClassDate(todayString());
      setRefresh((x) => x + 1);
      setSubjectName("");
      setSection("");
      setReason("");
      setMessage("Makeup request sent to the administrator for approval.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not submit the makeup request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="makeup-page">
      <PageHeader title="My absences and makeup requests" portal="Teacher portal">
        <div className="tools">
          <button onClick={() => setRefresh((x) => x + 1)}>Refresh</button>
          <button className="primary" disabled={busy} onClick={() => startRequest(null)}>
            New request
          </button>
        </div>
      </PageHeader>

      <section className="makeup-content">
        <section className="panel missed-classes">
          <div className="spread">
            <h2>My absences ({absences.length})</h2>
            <small>{lastUpdated && "Updated " + lastUpdated + " · "}Refreshes every 15 seconds</small>
          </div>
          {syncError && <p role="alert">{syncError}</p>}
          {!lastUpdated && !syncError && <p>Loading attendance…</p>}
          {lastUpdated && !absences.length && <p>No recorded absences.</p>}
          <div className="scroll">
            {absences.map((row) => (
              <article key={row.id} className="spread">
                <div>
                  <strong>
                    {row.subject} · {row.section}
                  </strong>
                  <p>
                    {displayDate(row.missed_date)} · {row.slot} · {row.room || "No room recorded"}
                  </p>
                </div>
                {stateFor(row) ? (
                  <span>Makeup · {stateFor(row)}</span>
                ) : (
                  <button disabled={busy} onClick={() => startRequest(row)}>
                    Request makeup
                  </button>
                )}
              </article>
            ))}
          </div>
        </section>
        <form id="request-form" className="create-user-card" onSubmit={submit}>
          <div className="create-user-title">
            <CalendarPlus size={18} />
            <strong>{source ? "Makeup for " + source.slot : "New request"}</strong>
          </div>
          <p>
            {session?.name} · {session?.teacherCode}
          </p>
          <label>
            Course title
            <input
              readOnly={!!source}
              value={subjectName}
              onChange={(event) => setSubjectName(event.target.value)}
              required
            />
          </label>
          <label>
            Section
            <input
              readOnly={!!source}
              value={section}
              onChange={(event) => setSection(event.target.value)}
              required
            />
          </label>
          <label>
            Original missed class date
            <input
              type="date"
              readOnly={!!source}
              value={originalClassDate}
              onChange={(event) => setOriginalClassDate(event.target.value)}
              required
            />
          </label>
          <label>
            Requested date
            <input
              type="date"
              value={requestedDate}
              onChange={(event) => setRequestedDate(event.target.value)}
              min={todayString()}
              required
            />
          </label>
          <label>
            Requested time slot
            <select value={requestedSlot} onChange={(event) => setRequestedSlot(event.target.value)}>
              {slots.map((slot) => (
                <option key={slot}>{slot}</option>
              ))}
            </select>
          </label>
          <label>
            Available room
            <select
              value={preferredRoom}
              onChange={(event) => setPreferredRoom(event.target.value)}
              required
              disabled={availableRooms.length === 0}
            >
              {availableRooms.map((room) => (
                <option key={room}>{room}</option>
              ))}
            </select>
          </label>
          <label>
            Reason
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} required />
          </label>
          {stale && (
            <p role="alert">This absence is no longer available. Choose another class or start a new request.</p>
          )}
          <button type="submit" disabled={busy || !!stale || !preferredRoom}>
            {busy ? "Sending request" : "Submit for approval"}
          </button>
          {message && (
            <p role="status" className="create-user-message">
              {message}
            </p>
          )}
        </form>

        <section className="makeup-content">
          <div className="makeup-summary">
            <CalendarPlus size={18} />
            <span>My makeup requests</span>
          </div>
          {requests.map((request) => (
            <article className="makeup-card" key={request.id}>
              <div>
                <strong>
                  {request.subjectName} · {request.section}
                </strong>
                <p>
                  Missed {displayDate(request.originalClassDate)} {request.originalSlot} · Requested{" "}
                  {displayDate(request.requestedDate)} at {request.requestedSlot}
                </p>
                <p>{request.reason}</p>
              </div>
              <div className="makeup-fields">
                <span>Status: {request.status}</span>
                {request.approvedRoom && <span>Approved room: {request.approvedRoom}</span>}
                {request.adminNote && <span>Admin note: {request.adminNote}</span>}
              </div>
            </article>
          ))}
          {requests.length === 0 && <p>No makeup requests submitted yet.</p>}
        </section>
      </section>
    </main>
  );
}
