"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, CalendarPlus, DoorOpen } from "lucide-react";
import { getAppSession, homePathForRole, type AppSession } from "@/lib/auth";
import { fetchClassRecords } from "@/lib/cloud";
import { type ClassRecord, type MakeupStatus } from "@/lib/db";
import { fetchMakeupRequests, getAvailableRooms, reviewMakeupRequest, type MakeupRequest } from "@/lib/makeup";
import { queueClassRecord, syncNow } from "@/lib/sync";

const slots = ["8:30-9:30", "9:30-10:30", "10:30-11:30", "11:30-12:30", "12:30-13:30", "14:00-15:00", "15:00-16:00"];
type AdminView = "requests" | "makeups" | "rooms";

function todayString() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString();
}

export default function MakeupsPage() {
  const [view, setView] = useState<AdminView>("requests");
  const [session, setSession] = useState<AppSession | null>(null);
  const [requests, setRequests] = useState<MakeupRequest[]>([]);
  const [records, setRecords] = useState<ClassRecord[]>([]);
  const [roomDate, setRoomDate] = useState(todayString());
  const [roomSlot, setRoomSlot] = useState(slots[2]);
  const [freeRooms, setFreeRooms] = useState<string[]>([]);
  const [roomsByRequest, setRoomsByRequest] = useState<Record<string, string[]>>({});
  const [selectedRooms, setSelectedRooms] = useState<Record<string, string>>({});
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const currentSession = await getAppSession();
        if (currentSession?.role !== "admin") {
          window.location.replace(currentSession ? homePathForRole(currentSession.role) : "/login");
          return;
        }
        setSession(currentSession);
        await refreshData();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not load makeup administration.");
      }
    })();
  }, []);

  useEffect(() => {
    let active = true;
    if (!session) return;
    void getAvailableRooms(roomDate, roomSlot)
      .then((rooms) => { if (active) setFreeRooms(rooms); })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Could not check room availability.");
      });
    return () => { active = false; };
  }, [roomDate, roomSlot]);

  async function refreshData() {
    const [allRequests, allRecords] = await Promise.all([
      fetchMakeupRequests(),
      fetchClassRecords(),
    ]);
    setRequests(allRequests);
    setRecords(allRecords);

    const pending = allRequests.filter((request) => request.status === "pending");
    const roomResults = await Promise.all(pending.map(async (request) => ({
      id: request.id,
      rooms: await getAvailableRooms(request.requestedDate, request.requestedSlot),
    })));
    const nextRooms = Object.fromEntries(roomResults.map((item) => [item.id, item.rooms]));
    setRoomsByRequest(nextRooms);
    setSelectedRooms((current) => {
      const selected: Record<string, string> = {};
      for (const result of roomResults) {
        const request = pending.find((item) => item.id === result.id);
        const previousRoom = current[result.id] || request?.preferredRoom || "";
        selected[result.id] = result.rooms.includes(previousRoom) ? previousRoom : result.rooms[0] || "";
      }
      return selected;
    });
  }

  async function decide(request: MakeupRequest, decision: "approved" | "rejected") {
    if (!session) return;
    const room = selectedRooms[request.id] || "";
    if (decision === "approved" && !room) {
      setMessage("Select a currently available room before approving.");
      return;
    }

    setMessage("");
    try {
      if (decision === "approved") {
        const currentAvailability = await getAvailableRooms(request.requestedDate, request.requestedSlot);
        if (!currentAvailability.includes(room)) {
          setRoomsByRequest((current) => ({ ...current, [request.id]: currentAvailability }));
          setMessage("That room is no longer available. Choose another room.");
          return;
        }
      }
      await reviewMakeupRequest(request.id, session.id, decision, decision === "approved" ? room : null, adminNotes[request.id] || "");
      await refreshData();
      setMessage(`Request ${decision}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Could not ${decision} this request.`);
    }
  }

  async function updateMakeup(record: ClassRecord, patch: Partial<ClassRecord>) {
    const updated = { ...record, ...patch, updatedAt: new Date().toISOString() };
    try {
      await queueClassRecord(updated);
      await syncNow();
      setRecords((current) => current.map((item) => item.id === record.id ? updated : item));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the makeup details.");
    }
  }

  const absences = records.filter((record) => record.status === "Absent");
  const pendingRequests = requests.filter((request) => request.status === "pending");

  return (
    <main className="makeup-page">
      <header className="makeup-header">
        <a className="makeup-back" href="/admin/timetable" aria-label="Back to administration"><ArrowLeft size={20} /></a>
        <div><p className="eyebrow">Administration</p><h1>Makeup requests and rooms</h1></div>
        <div className="makeup-tabs">
          <button className={view === "requests" ? "active" : ""} onClick={() => setView("requests")}>Teacher requests ({pendingRequests.length})</button>
          <button className={view === "makeups" ? "active" : ""} onClick={() => setView("makeups")}>Absences</button>
          <button className={view === "rooms" ? "active" : ""} onClick={() => setView("rooms")}>Free rooms</button>
        </div>
      </header>

      {message && <p className="excel-message">{message}</p>}

      {view === "requests" ? (
        <section className="makeup-content">
          {requests.map((request) => (
            <article className="makeup-card" key={request.id}>
              <div>
                <strong>{request.teacherName} ({request.teacherCode}) · {request.subjectName}</strong>
                <p>{request.section} · Missed {displayDate(request.originalClassDate)}</p>
                <p>Requested {displayDate(request.requestedDate)} · {request.requestedSlot} · Preferred room: {request.preferredRoom || "None"}</p>
                <p>{request.reason}</p>
                <strong>Status: {request.status}{request.approvedRoom ? ` · Approved room: ${request.approvedRoom}` : ""}</strong>
              </div>
              {request.status === "pending" && (
                <div className="makeup-fields">
                  <label>Available room
                    <select
                      value={selectedRooms[request.id] || ""}
                      onChange={(event) => setSelectedRooms((current) => ({ ...current, [request.id]: event.target.value }))}
                      disabled={(roomsByRequest[request.id] || []).length === 0}
                    >
                      {(roomsByRequest[request.id] || []).map((room) => <option key={room}>{room}</option>)}
                    </select>
                  </label>
                  <label>Admin note<textarea value={adminNotes[request.id] || ""} onChange={(event) => setAdminNotes((current) => ({ ...current, [request.id]: event.target.value }))} /></label>
                  <button disabled={!selectedRooms[request.id]} onClick={() => void decide(request, "approved")}>Approve</button>
                  <button onClick={() => void decide(request, "rejected")}>Reject</button>
                  {(roomsByRequest[request.id] || []).length === 0 && <span>No rooms are available for this slot.</span>}
                </div>
              )}
              {request.adminNote && <p>Admin note: {request.adminNote}</p>}
            </article>
          ))}
          {requests.length === 0 && <div className="makeup-empty"><CalendarPlus size={28} /><h2>No teacher requests</h2><p>Teacher makeup requests will appear here for approval.</p></div>}
        </section>
      ) : view === "makeups" ? (
        <section className="makeup-content">
          <div className="makeup-summary"><CalendarPlus size={18} /><span>{absences.length} absence records</span></div>
          {absences.map((record) => (
            <article className="makeup-card" key={record.id}>
              <div>
                <strong>{record.subjectCode} — {record.subjectName}</strong>
                <p>{record.section} · {record.teacherCode} · {record.reason}</p>
              </div>
              <div className="makeup-fields">
                <label>Date<input type="date" value={record.makeupDate || ""} onChange={(event) => void updateMakeup(record, { makeupDate: event.target.value })} /></label>
                <label>Time<input type="time" value={record.makeupTime || ""} onChange={(event) => void updateMakeup(record, { makeupTime: event.target.value })} /></label>
                <label>Room<input value={record.makeupRoom || ""} onChange={(event) => void updateMakeup(record, { makeupRoom: event.target.value })} placeholder="Room" /></label>
                <label>Status
                  <select value={record.makeupStatus || "Pending"} onChange={(event) => void updateMakeup(record, { makeupStatus: event.target.value as MakeupStatus })}>
                    <option>Pending</option>
                    <option>Completed</option>
                    <option>Cancelled</option>
                  </select>
                </label>
              </div>
            </article>
          ))}
          {absences.length === 0 && <div className="makeup-empty"><CalendarPlus size={28} /><h2>No absences need a makeup</h2><p>Absent teacher records will appear here.</p></div>}
        </section>
      ) : (
        <section className="room-content">
          <div className="room-controls">
            <label>Room date<input type="date" value={roomDate} onChange={(event) => setRoomDate(event.target.value)} /></label>
            <label>Time slot
              <select value={roomSlot} onChange={(event) => setRoomSlot(event.target.value)}>{slots.map((slot) => <option key={slot}>{slot}</option>)}</select>
            </label>
          </div>
          <div className="room-summary"><DoorOpen size={20} /><span>{freeRooms.length} free rooms</span></div>
          <div className="room-grid">
            {freeRooms.map((room) => <div className="room-free" key={room}>{room}</div>)}
            {freeRooms.length === 0 && <p>No free rooms are available for this date and slot.</p>}
          </div>
        </section>
      )}
    </main>
  );
}
