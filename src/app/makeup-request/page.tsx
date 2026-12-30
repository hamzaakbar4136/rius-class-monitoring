"use client";

import PageHeader from "@/app/PageHeader";

import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { getAppSession, homePathForRole, type AppSession } from "@/lib/auth";
import { fetchMakeupRequests, getAvailableRooms, submitMakeupRequest, type MakeupRequest } from "@/lib/makeup";

const slots = [
  "8:30-9:30",
  "9:30-10:30",
  "10:30-11:30",
  "11:30-12:30",
  "12:30-13:30",
  "14:00-15:00",
  "15:00-16:00",
];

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

export default function MakeupRequestPage() {
  const [session, setSession] = useState<AppSession | null>(null);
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
        setRequests((await fetchMakeupRequests()).filter((r) => r.teacherUserId === currentSession.id));
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Could not load makeup requests.");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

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
      await submitMakeupRequest({
        subjectName,
        section,
        originalClassDate,
        requestedDate,
        requestedSlot,
        preferredRoom,
        reason,
      });
      setRequests((await fetchMakeupRequests()).filter((r) => r.teacherUserId === session?.id));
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
      <PageHeader title="Request a makeup class" portal="Teacher portal" />

      <section className="makeup-content">
        <form className="create-user-card" onSubmit={submit}>
          <div className="create-user-title">
            <CalendarPlus size={18} />
            <strong>New request</strong>
          </div>
          <p>
            {session?.name} · {session?.teacherCode}
          </p>
          <label>
            Course title
            <input value={subjectName} onChange={(event) => setSubjectName(event.target.value)} required />
          </label>
          <label>
            Section
            <input value={section} onChange={(event) => setSection(event.target.value)} required />
          </label>
          <label>
            Original missed class date
            <input
              type="date"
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
          <button type="submit" disabled={busy || !preferredRoom}>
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
                  Missed {displayDate(request.originalClassDate)} · Requested {displayDate(request.requestedDate)}{" "}
                  at {request.requestedSlot}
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
