"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CalendarPlus, DoorOpen } from "lucide-react";
import { db, type ClassRecord, type MakeupStatus } from "@/lib/db";
import { queueClassRecord } from "@/lib/sync";
import { getLocalSession } from "@/lib/auth";

const slots = ["8:30-9:30", "9:30-10:30", "10:30-11:30", "11:30-12:30", "12:30-13:30", "14:00-15:00", "15:00-16:00"];

function todayString() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function MakeupsPage() {
  const [view, setView] = useState<"makeups" | "rooms">("makeups");
  const [records, setRecords] = useState<ClassRecord[]>([]);
  const [roomDate, setRoomDate] = useState(todayString());
  const [roomSlot, setRoomSlot] = useState(slots[2]);
  const [roomCatalogue, setRoomCatalogue] = useState("G06, B11, F-205, F-204, G05, G07, B12, B13");

  useEffect(() => {
    const session = getLocalSession();
    if (session?.role !== "admin") {
      window.location.replace(session ? "/monitor" : "/login");
      return;
    }
    void db.classRecords.toArray().then(setRecords);
  }, []);

  const absences = useMemo(() => records.filter((record) => record.status === "Absent"), [records]);

  async function updateMakeup(record: ClassRecord, patch: Partial<ClassRecord>) {
    const updated = { ...record, ...patch, updatedAt: new Date().toISOString() };
    await queueClassRecord(updated);
    setRecords((current) => current.map((item) => item.id === record.id ? updated : item));
  }

  const occupiedRooms = useMemo(() => {
    return new Set(records
      .filter((record) => record.date === roomDate && record.slot === roomSlot && record.status !== "Unchecked")
      .map((record) => record.room.trim())
      .filter(Boolean));
  }, [records, roomDate, roomSlot]);

  const catalogue = useMemo(() => {
    const custom = roomCatalogue.split(",").map((room) => room.trim()).filter(Boolean);
    const fromRecords = records.map((record) => record.room.trim()).filter(Boolean);
    return Array.from(new Set([...custom, ...fromRecords])).sort();
  }, [roomCatalogue, records]);

  const freeRooms = catalogue.filter((room) => !occupiedRooms.has(room));

  return (
    <main className="makeup-page">
      <header className="makeup-header">
        <a className="makeup-back" href="/monitor" aria-label="Back to monitor"><ArrowLeft size={20} /></a>
        <div><p className="eyebrow">Stage 5</p><h1>Makeups and free rooms</h1></div>
        <div className="makeup-tabs">
          <button className={view === "makeups" ? "active" : ""} onClick={() => setView("makeups")}>Makeups</button>
          <button className={view === "rooms" ? "active" : ""} onClick={() => setView("rooms")}>Free rooms</button>
        </div>
      </header>

      {view === "makeups" ? (
        <section className="makeup-content">
          <div className="makeup-summary"><CalendarPlus size={18} /><span>{absences.length} absence records</span></div>
          {absences.map((record) => (
            <article className="makeup-card" key={record.id}>
              <div>
                <strong>{record.subjectCode} — {record.subjectName}</strong>
                <p>{record.section} · {record.teacherCode} · {record.reason}</p>
              </div>
              <div className="makeup-fields">
                <label>Date<input type="date" value={record.makeupDate || ""} onChange={(event) => updateMakeup(record, { makeupDate: event.target.value })} /></label>
                <label>Time<input type="time" value={record.makeupTime || ""} onChange={(event) => updateMakeup(record, { makeupTime: event.target.value })} /></label>
                <label>Room<input value={record.makeupRoom || ""} onChange={(event) => updateMakeup(record, { makeupRoom: event.target.value })} placeholder="Room" /></label>
                <label>Status
                  <select value={record.makeupStatus || "Pending"} onChange={(event) => updateMakeup(record, { makeupStatus: event.target.value as MakeupStatus })}>
                    <option>Pending</option>
                    <option>Completed</option>
                    <option>Cancelled</option>
                  </select>
                </label>
              </div>
            </article>
          ))}
          {absences.length === 0 && <div className="makeup-empty"><CalendarPlus size={28} /><h2>No absences need a makeup</h2><p>Mark a class absent in Daily Monitoring to add it here.</p></div>}
        </section>
      ) : (
        <section className="room-content">
          <div className="room-controls">
            <label>Room date<input type="date" value={roomDate} onChange={(event) => setRoomDate(event.target.value)} /></label>
            <label>Time slot
              <select value={roomSlot} onChange={(event) => setRoomSlot(event.target.value)}>{slots.map((slot) => <option key={slot}>{slot}</option>)}</select>
            </label>
            <label className="room-catalogue">Room catalogue<textarea value={roomCatalogue} onChange={(event) => setRoomCatalogue(event.target.value)} placeholder="Comma-separated rooms" /></label>
          </div>
          <div className="room-summary"><DoorOpen size={20} /><span>{freeRooms.length} free rooms</span><span>{occupiedRooms.size} occupied rooms</span></div>
          <div className="room-grid">
            {freeRooms.map((room) => <div className="room-free" key={room}>{room}</div>)}
            {catalogue.filter((room) => occupiedRooms.has(room)).map((room) => <div className="room-occupied" key={room}>{room}<span>Occupied</span></div>)}
          </div>
        </section>
      )}
    </main>
  );
}
