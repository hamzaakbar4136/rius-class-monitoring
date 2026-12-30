"use client";
import { useEffect, useState } from "react";
import PageHeader from "../PageHeader";
import { minutes, campusDate, counts, currentSlot, groupBy, key, offset } from "@/lib/academic";
import { fetchClassRecords, requireSupabase, schedule } from "@/lib/cloud";
import { getAppSession, homePathForRole } from "@/lib/auth";
import { fetchMakeupRequests } from "@/lib/makeup";
import { Bell, RefreshCw, Printer, Download, Copy } from "lucide-react";

async function load(from: string, to: string) {
  const session = await getAppSession();
  if (session?.role !== "admin") {
    location.replace(session ? homePathForRole(session.role) : "/login");
    throw Error("Administrator access required");
  }
  const [plan, marks, requests, log] = await Promise.all([
    schedule(from, to),
    fetchClassRecords(from, to),
    fetchMakeupRequests(),
    requireSupabase().from("activity_log").select("*").order("id", { ascending: false }).limit(100),
  ]);
  if (log.error) throw Error(log.error.message);
  const index = new Map(marks.map((m) => [m.date + key(m), m]));
  const rows = plan
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        minutes(a.slot.split("-")[0]) - minutes(b.slot.split("-")[0]) ||
        a.room.localeCompare(b.room, undefined, { numeric: true }),
    )
    .map((r) => {
      const mark = index.get(r.date + key(r));
      return {
        ...r,
        recordId: mark?.id,
        status: mark?.status || ("Unchecked" as const),
        reason: mark?.reason || "",
        late: mark?.lateTime || "",
        remarks: mark?.remarks || "",
        reporter: mark?.reportedBy || "",
        makeup: mark?.makeupStatus || "",
      };
    });
  return { rows, requests, log: log.data, updated: new Date().toLocaleTimeString() };
}
const statuses = ["Present", "Absent", "Late", "Unchecked"] as const;
export default function Dashboard() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const end = () => setPrinting(false);
    window.addEventListener("afterprint", end);
    return () => window.removeEventListener("afterprint", end);
  }, []);
  const [date, setDate] = useState(() => campusDate()),
    [period, setPeriod] = useState("Day");
  const [dept, setDept] = useState(""),
    [teacher, setTeacher] = useState(""),
    [status, setStatus] = useState(""),
    [live, setLive] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof load>>>(),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0),
    [limit, setLimit] = useState(50);
  const [notice, setNotice] = useState(""),
    [alerts, setAlerts] = useState(false);
  const from =
    period === "Month"
      ? date.slice(0, 8) + "01"
      : period === "Week"
        ? offset(date, -((new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7))
        : date;
  const to =
    period === "Month"
      ? offset(offset(from, 32).slice(0, 8) + "01", -1)
      : period === "Week"
        ? offset(from, 6)
        : date;
  useEffect(() => {
    let active = true,
      busy = false,
      previous: string | undefined;
    setData(undefined);
    setError("");
    async function update() {
      if (busy) return;
      busy = true;
      try {
        const result = await load(from, to);
        if (!active) return;
        setData(result);
        setError("");
        const message =
          result.requests.filter((r) => r.status === "pending").length +
          " pending requests · " +
          counts(result.rows).Absent +
          " absent periods";
        if (alerts && previous && previous !== message && Notification.permission === "granted")
          new Notification("RIUS monitoring", { body: message });
        previous = message;
      } catch (e) {
        if (active)
          setError(
            e instanceof Error ? e.message : "Could not refresh. Check the database migration and connection.",
          );
      } finally {
        busy = false;
      }
    }
    void update();
    const timer = setInterval(() => {
      if (!document.hidden) void update();
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [from, to, refresh, alerts]);
  const all = data?.rows || [];
  const person = (r: (typeof all)[number]) =>
    [r.teacherName, r.teacherCode].filter(Boolean).join(" · ") || "Unassigned";
  const filtered = all.filter(
    (r) =>
      (!dept || (r.department || "Unassigned") === dept) &&
      (!teacher || person(r) === teacher) &&
      (!live || (r.date === campusDate() && currentSlot([r.slot]))),
  );
  const rows = filtered.filter((r) => !status || r.status === status);
  const totals = counts(filtered);
  const days = groupBy(filtered, (r) => r.date);
  const weekly = groupBy(filtered, (r) =>
    offset(r.date, -((new Date(r.date + "T12:00:00Z").getUTCDay() + 6) % 7)),
  );
  const departments = groupBy(filtered, (r) => r.department);
  const people = groupBy(filtered, person);
  const pending = data?.requests.filter((r) => r.status === "pending").length || 0;
  const overdue = filtered.filter(
    (r) =>
      r.status === "Absent" &&
      !["Completed", "Cancelled"].includes(r.makeup) &&
      !data?.requests.some(
        (m) =>
          (m.sourceId ? m.sourceId === r.recordId : m.originalClassDate === r.date) &&
          m.teacherCode === r.teacherCode &&
          m.section === r.section &&
          m.status === "completed" &&
          [r.subjectCode, r.subjectName].includes(m.subjectName),
      ),
  );
  const summary =
    "*RIUS monitoring* · " +
    from +
    (from === to ? "" : " to " + to) +
    "\n" +
    [dept, teacher, live ? "Ongoing" : "", status].filter(Boolean).join(" · ") +
    "\n" +
    rows.length +
    " periods · " +
    statuses.map((s) => s + " " + counts(rows)[s]).join(" · ") +
    "\n" +
    rows
      .filter((r) => r.status === "Absent" || r.status === "Late")
      .map((r) => [r.date, r.slot, r.teacherCode, r.section, r.status, r.late].join(" "))
      .join("\n");
  async function excel() {
    const x = await import("xlsx");
    const book = x.utils.book_new();
    const sheets = {
      Attendance: rows.map((r) => ({
        Date: r.date,
        Slot: r.slot,
        Teacher: r.teacherName,
        Code: r.teacherCode,
        Section: r.section,
        Department: r.department,
        Course: r.subjectName,
        Room: r.room,
        Status: r.status,
        Late: r.late,
        Reason: r.reason,
        Remarks: r.remarks,
        Reporter: r.reporter,
      })),
      Weekly: weekly.map(([Monday, items]) => ({ Monday, ...counts(items) })),
      Teachers: people.map(([Teacher, items]) => ({ Teacher, ...counts(items) })),
      Departments: departments.map(([Department, items]) => ({ Department, ...counts(items) })),
      Daily: days.map(([Date, items]) => ({ Date, ...counts(items) })),
    };
    for (const [name, entries] of Object.entries(sheets)) {
      const sheet = x.utils.json_to_sheet(entries);
      sheet["!cols"] = Object.keys(entries[0] || {}).map(() => ({ wch: 20 }));
      x.utils.book_append_sheet(book, sheet, name);
    }
    x.writeFile(book, "RIUS-" + from + "-" + to + ".xlsx");
  }
  return (
    <main>
      <PageHeader title="Academic monitoring">
        <div className="tools">
          <button onClick={() => setRefresh((x) => x + 1)}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button
            aria-pressed={alerts}
            onClick={async () => {
              if (alerts) return setAlerts(false);
              if ("Notification" in window && (await Notification.requestPermission()) === "granted")
                setAlerts(true);
              else setNotice("Browser alerts unavailable. Check site permissions.");
            }}
          >
            <Bell size={16} />
            {alerts ? "Alerts on" : "Enable alerts"}
          </button>
        </div>
      </PageHeader>
      <div className="board">
        <div className="tools filters">
          {["Day", "Week", "Month"].map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => {
                setPeriod(p);
                setLive(false);
              }}
            >
              {p}
            </button>
          ))}
          <input
            aria-label="Report date"
            type="date"
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
              setLive(false);
            }}
          />
          <select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">All departments</option>
            {groupBy(all, (r) => r.department).map(([k]) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select aria-label="Teacher" value={teacher} onChange={(e) => setTeacher(e.target.value)}>
            <option value="">All teachers</option>
            {groupBy(all, person).map(([k]) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <button
            aria-pressed={live}
            onClick={() => {
              setLive(!live);
              setPeriod("Day");
              setDate(campusDate());
            }}
          >
            Ongoing now
          </button>
          <button
            onClick={() => {
              setTeacher("");
              setDept("");
              setLive(false);
              setStatus("");
            }}
          >
            Clear filters
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Loading schedule and attendance…</p>}
        {data && (
          <>
            <div className="spread">
              <strong>
                {from}
                {to !== from ? " — " + to : ""} · {dept || "All departments"} · {teacher || "All teachers"}{" "}
                {live ? "· Ongoing" : ""}
              </strong>
              <small>Updated {data.updated} · Refreshes every 30s</small>
            </div>
            <div className="metrics">
              {["", ...statuses].map((s) => (
                <button key={s} aria-pressed={status === s} onClick={() => setStatus(status === s ? "" : s)}>
                  {s || "Scheduled"}
                  <b>{s ? totals[s as keyof typeof totals] : totals.total}</b>
                </button>
              ))}
            </div>
            <section className="panel">
              <div className="spread">
                <strong>Monitoring completion</strong>
                <strong>{totals.completion}%</strong>
              </div>
              <progress max="100" value={totals.completion} />
            </section>
            <div className="tools shortcuts">
              <a href="/monitor">Record attendance →</a>
              <a href="/makeups">{pending} pending requests →</a>
              <a href={"/makeups?view=makeups&from=" + from + "&to=" + to}>
                {overdue.length} open absences in view →
              </a>
              <a href="/admin/timetable">Manage timetable →</a>
            </div>
            {days.length > 1 && (
              <section className="panel">
                <h2>Daily attendance · {period}</h2>
                <div className="graph">
                  {days.map(([d, items]) => {
                    const c = counts(items);
                    return (
                      <button
                        key={d}
                        title={d + " · " + c.completion + "% checked"}
                        onClick={() => {
                          setPeriod("Day");
                          setDate(d);
                        }}
                      >
                        {statuses.map((s) => (
                          <span key={s} style={{ height: (c[s] * 100) / c.total + "%" }} />
                        ))}
                        <small>{d.slice(8)}</small>
                      </button>
                    );
                  })}
                </div>
                <div className="legend">
                  {statuses.map((s) => (
                    <span key={s}>{s}</span>
                  ))}
                </div>
                {period === "Month" &&
                  weekly.map(([week, list]) => (
                    <p key={week}>
                      Week of {week} · {counts(list).completion}% checked · {counts(list).Absent} absent ·{" "}
                      {counts(list).Late} late
                    </p>
                  ))}
              </section>
            )}
            <div className="columns">
              {[
                ["Daily progress", days],
                ["Departments", departments],
                ["Teacher performance", people],
              ].map(([label, groups]) => (
                <section key={String(label)} className="panel">
                  <h2>{String(label)}</h2>
                  <div className="scroll">
                    {(groups as typeof days).map(([name, items]) => {
                      const c = counts(items);
                      return (
                        <div className="trend" key={name}>
                          <strong>{name}</strong>
                          <small>
                            {c.Present} present · {c.Absent} absent · {c.Late} late · {c.Unchecked} unchecked
                          </small>
                          <progress max="100" value={c.completion} />
                          {label === "Teacher performance" &&
                            name !== "Unassigned" &&
                            (c.Absent >= 2 || c.Late >= 2) && <mark>Repeated incidents</mark>}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
            <section className="panel">
              <div className="spread">
                <h2>
                  {status || "All classes"} · {rows.length}
                </h2>
                <div className="tools">
                  <button
                    title="Copy the selected attendance view"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(summary);
                        setNotice("Summary copied for WhatsApp.");
                      } catch {
                        setNotice("Clipboard access blocked.");
                      }
                    }}
                  >
                    <Copy size={16} /> Copy summary
                  </button>
                  <button
                    onClick={() => {
                      setPrinting(true);
                      setTimeout(() => window.print(), 150);
                    }}
                  >
                    <Printer size={16} /> Print / PDF
                  </button>
                  <button className="primary" onClick={excel}>
                    <Download size={16} /> Excel
                  </button>
                </div>
              </div>
              <p role="status">{notice}</p>
              {!rows.length ? (
                <p>No classes match this view.</p>
              ) : (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {["Date", "Time", "Section", "Course", "Teacher", "Room", "Status", "Details"].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(printing ? rows : rows.slice(0, limit)).map((r) => (
                        <tr key={r.date + r.id}>
                          <td>{r.date}</td>
                          <td>{r.slot}</td>
                          <td>{r.section}</td>
                          <td>{r.subjectName}</td>
                          <td>{person(r)}</td>
                          <td>{r.room}</td>
                          <td>
                            <span className={"status-badge " + r.status.toLowerCase()}>{r.status}</span>
                          </td>
                          <td>{[r.late, r.reason, r.remarks].filter(Boolean).join(" · ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {limit < rows.length && <button onClick={() => setLimit(limit + 100)}>Show 100 more</button>}
            </section>
            <details className="panel audit">
              <summary>Activity log · Latest 100 changes</summary>
              {data.log.map((item) => (
                <p key={item.id}>
                  {new Date(item.happened_at).toLocaleString()} · {item.actor} · {item.action} {item.entity} ·{" "}
                  {item.details}
                </p>
              ))}
            </details>
          </>
        )}
      </div>
    </main>
  );
}
