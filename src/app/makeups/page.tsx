"use client";

import { requireSupabase } from "@/lib/cloud";
import PageHeader from "@/app/PageHeader";

import { useEffect, useState } from "react";
import { CalendarPlus, DoorOpen } from "lucide-react";
import { getAppSession, homePathForRole, type AppSession } from "@/lib/auth";
import { fetchClassRecords } from "@/lib/cloud";
import { type ClassRecord, type MakeupStatus } from "@/lib/db";
import { fetchMakeupRequests, getAvailableRooms, reviewMakeupRequest, type MakeupRequest } from "@/lib/makeup";
import { queueClassRecord, syncNow } from "@/lib/sync";

const slots = [
  "8:30-9:30",
  "9:30-10:30",
  "10:30-11:30",
  "11:30-12:30",
  "12:30-13:30",
  "14:00-15:00",
  "15:00-16:00",
];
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

function Booking({ record, refresh }: { record: ClassRecord; refresh: () => Promise<void> }) {
  const [date, setDate] = useState(record.makeupDate || todayString());
  const [slot, setSlot] = useState(
    slots.find((s) => s.startsWith((record.makeupTime || "").replace(/^0/, "") + "-")) || slots[0],
  );
  const [rooms, setRooms] = useState<string[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setRooms([]);
    setError("");
    if (date)
      void getAvailableRooms(date, slot)
        .then((list) => {
          if (active) {
            setRooms(list);
            if (!list.length) setError("No free rooms");
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [date, slot]);
  return (
    <form
      className="makeup-fields"
      onSubmit={async (e) => {
        e.preventDefault();
        const room = new FormData(e.currentTarget).get("room");
        setBusy(true);
        try {
          const { error } = await requireSupabase()
            .from("makeup_requests")
            .insert({
              source_record_id: record.id,
              status: "approved",
              requested_date: date,
              requested_slot: slot,
              approved_room: room,
              reason: record.reason || "Scheduled by administrator",
            });
          if (error) throw Error(error.message);
          await refresh();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not book");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Date
        <input type="date" required min={todayString()} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        Time
        <select value={slot} onChange={(e) => setSlot(e.target.value)}>
          {slots.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        Free room
        <select name="room" required defaultValue={record.makeupRoom}>
          {rooms.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      <button disabled={busy || !rooms.length}>Book makeup</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
export default function MakeupsPage() {
  const [range, setRange] = useState<string[]>([]);
  const [booking, setBooking] = useState("");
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
        const params = new URLSearchParams(location.search);
        if (params.get("view") === "makeups") setView("makeups");
        if (params.get("from") && params.get("to")) setRange([params.get("from")!, params.get("to")!]);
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
      .then((rooms) => {
        if (active) setFreeRooms(rooms);
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Could not check room availability.");
      });
    return () => {
      active = false;
    };
  }, [roomDate, roomSlot]);

  async function refreshData() {
    const [allRequests, allRecords] = await Promise.all([fetchMakeupRequests(), fetchClassRecords()]);
    setRequests(allRequests);
    setRecords(allRecords);

    const pending = allRequests.filter((request) => request.status === "pending");
    const roomResults = await Promise.all(
      pending.map(async (request) => ({
        id: request.id,
        rooms: await getAvailableRooms(request.requestedDate, request.requestedSlot).catch((): string[] => []),
      })),
    );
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
      await reviewMakeupRequest(
        request.id,
        session.id,
        decision,
        decision === "approved" ? room : null,
        adminNotes[request.id] || "",
      );
      await refreshData();
      setMessage(`Request ${decision}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Could not ${decision} this request.`);
    }
  }

  async function complete(id: string) {
    const { error } = await requireSupabase()
      .from("makeup_requests")
      .update({ status: "completed" })
      .eq("id", id)
      .eq("status", "approved")
      .select("id")
      .single();
    if (error) return setMessage(error.message);
    await refreshData();
  }
  async function updateMakeup(record: ClassRecord, patch: Partial<ClassRecord>) {
    const updated = { ...record, ...patch, updatedAt: new Date().toISOString() };
    try {
      if (!session) return;
      await queueClassRecord(updated, session.id);
      await syncNow();
      setRecords((current) => current.map((item) => (item.id === record.id ? updated : item)));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the makeup details.");
    }
  }

  const absences = records.filter(
    (record) =>
      record.status === "Absent" && (!range.length || (record.date >= range[0] && record.date <= range[1])),
  );
  const pendingRequests = requests.filter((request) => request.status === "pending");

  return (
    <main className="makeup-page">
      <PageHeader title="Makeup requests and rooms">
        <div className="makeup-tabs">
          <button
            aria-pressed={view === "requests"}
            className={view === "requests" ? "active" : ""}
            onClick={() => setView("requests")}
          >
            Teacher requests ({pendingRequests.length})
          </button>
          <button
            aria-pressed={view === "makeups"}
            className={view === "makeups" ? "active" : ""}
            onClick={() => setView("makeups")}
          >
            Absences
          </button>
          <button
            aria-pressed={view === "rooms"}
            className={view === "rooms" ? "active" : ""}
            onClick={() => setView("rooms")}
          >
            Free rooms
          </button>
        </div>
      </PageHeader>

      {message && <p className="excel-message">{message}</p>}

      {view === "requests" ? (
        <section className="makeup-content">
          {requests.map((request) => (
            <article className="makeup-card" key={request.id}>
              <div>
                <strong>
                  {request.teacherName} ({request.teacherCode}) · {request.subjectName}
                </strong>
                <p>
                  {request.section} · Missed {displayDate(request.originalClassDate)} {request.originalSlot}
                </p>
                <p>
                  Requested {displayDate(request.requestedDate)} · {request.requestedSlot} · Preferred room:{" "}
                  {request.preferredRoom || "None"}
                </p>
                <p>{request.reason}</p>
                <strong>
                  Status: {request.status}
                  {request.approvedRoom ? ` · Approved room: ${request.approvedRoom}` : ""}
                </strong>
              </div>
              {request.status === "approved" && (
                <button className="primary" onClick={() => void complete(request.id)}>
                  Mark completed
                </button>
              )}
              {request.status === "pending" && (
                <div className="makeup-fields">
                  <label>
                    Available room
                    <select
                      value={selectedRooms[request.id] || ""}
                      onChange={(event) =>
                        setSelectedRooms((current) => ({ ...current, [request.id]: event.target.value }))
                      }
                      disabled={(roomsByRequest[request.id] || []).length === 0}
                    >
                      {(roomsByRequest[request.id] || []).map((room) => (
                        <option key={room}>{room}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Admin note
                    <textarea
                      value={adminNotes[request.id] || ""}
                      onChange={(event) =>
                        setAdminNotes((current) => ({ ...current, [request.id]: event.target.value }))
                      }
                    />
                  </label>
                  <button disabled={!selectedRooms[request.id]} onClick={() => void decide(request, "approved")}>
                    Approve
                  </button>
                  <button onClick={() => void decide(request, "rejected")}>Reject</button>
                  {(roomsByRequest[request.id] || []).length === 0 && (
                    <span>No rooms are available for this slot.</span>
                  )}
                </div>
              )}
              {request.adminNote && <p>Admin note: {request.adminNote}</p>}
            </article>
          ))}
          {requests.length === 0 && (
            <div className="makeup-empty">
              <CalendarPlus size={28} />
              <h2>No teacher requests</h2>
              <p>Teacher makeup requests will appear here for approval.</p>
            </div>
          )}
        </section>
      ) : view === "makeups" ? (
        <section className="makeup-content">
          {range.length > 0 && (
            <div className="tools">
              {range.join(" to ")} <button onClick={() => setRange([])}>Show all dates</button>
            </div>
          )}
          <div className="makeup-summary">
            <CalendarPlus size={18} />
            <span>
              {absences.filter((r) => !["Cancelled", "Completed"].includes(r.makeupStatus || "")).length}{" "}
              outstanding · {absences.length} absence records
            </span>
          </div>
          {absences.map((record) => (
            <article className="makeup-card" key={record.id}>
              <div>
                <strong>
                  {record.subjectCode} — {record.subjectName}
                </strong>
                <p>
                  {record.date} · {record.slot} · {record.section} · {record.teacherCode} · {record.reason}
                </p>
              </div>
              {requests.some((q) => q.sourceId === record.id && q.status === "pending") ? (
                <button className="primary" onClick={() => setView("requests")}>
                  Review pending request
                </button>
              ) : requests.some(
                  (q) => q.sourceId === record.id && ["approved", "completed"].includes(q.status),
                ) ? (
                <strong>
                  {record.makeupDate} · {record.makeupTime} · {record.makeupRoom} ·{" "}
                  {record.makeupStatus === "Completed" ? "Completed" : "Booked"}
                </strong>
              ) : (
                <>
                  <div className="tools">
                    <button onClick={() => setBooking(booking === record.id ? "" : record.id)}>
                      {booking === record.id ? "Close" : "Arrange makeup"}
                    </button>
                  </div>
                  {booking === record.id ? (
                    <Booking record={record} refresh={refreshData} />
                  ) : (
                    <div className="makeup-fields">
                      <label>
                        Date
                        <input
                          type="date"
                          value={record.makeupDate || ""}
                          onChange={(event) => void updateMakeup(record, { makeupDate: event.target.value })}
                        />
                      </label>
                      <label>
                        Proposed time
                        <input
                          type="time"
                          value={record.makeupTime || ""}
                          onChange={(event) => void updateMakeup(record, { makeupTime: event.target.value })}
                        />
                      </label>
                      <label>
                        Proposed room
                        <input
                          value={record.makeupRoom || ""}
                          onChange={(event) => void updateMakeup(record, { makeupRoom: event.target.value })}
                          placeholder="Room"
                        />
                      </label>
                      <label>
                        Status
                        <select
                          value={record.makeupStatus || "Pending"}
                          onChange={(event) =>
                            void updateMakeup(record, { makeupStatus: event.target.value as MakeupStatus })
                          }
                        >
                          <option>Pending</option>
                          <option>Completed</option>
                          <option>Cancelled</option>
                        </select>
                      </label>
                    </div>
                  )}
                </>
              )}
            </article>
          ))}
          {absences.length === 0 && (
            <div className="makeup-empty">
              <CalendarPlus size={28} />
              <h2>No absences need a makeup</h2>
              <p>Absent teacher records will appear here.</p>
            </div>
          )}
        </section>
      ) : (
        <section className="room-content">
          <div className="room-controls">
            <label>
              Room date
              <input type="date" value={roomDate} onChange={(event) => setRoomDate(event.target.value)} />
            </label>
            <label>
              Time slot
              <select value={roomSlot} onChange={(event) => setRoomSlot(event.target.value)}>
                {slots.map((slot) => (
                  <option key={slot}>{slot}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="room-summary">
            <DoorOpen size={20} />
            <span>{freeRooms.length} free rooms</span>
          </div>
          <div className="room-grid">
            {freeRooms.map((room) => (
              <div className="room-free" key={room}>
                {room}
              </div>
            ))}
            {freeRooms.length === 0 && <p>No free rooms are available for this date and slot.</p>}
          </div>
        </section>
      )}
    </main>
  );
}
