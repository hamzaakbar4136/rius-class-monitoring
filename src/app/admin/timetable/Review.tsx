import { useEffect, useMemo, useState } from "react";
import { conflicts, key } from "@/lib/academic";
import { publishedDates, weekRows } from "@/lib/cloud";
import type { TimetableClass } from "@/lib/db";
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const fields = [
  "slot",
  "section",
  "subjectCode",
  "subjectName",
  "teacherCode",
  "teacherName",
  "room",
  "department",
  "programme",
] as const;
function signature(r: TimetableClass) {
  return [r.dayOfWeek, key(r), r.subjectName, r.teacherName, r.department, r.programme, r.lectureType].join("|");
}
export default function Review({
  input,
  date,
  busy,
  publish,
}: {
  input: TimetableClass[];
  date: string;
  busy: boolean;
  publish: (rows: TimetableClass[]) => Promise<void>;
}) {
  const [rows, setRows] = useState(input),
    [base, setBase] = useState<TimetableClass[]>([]),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("All"),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0);
  useEffect(() => {
    setRows(input);
    setPage(0);
  }, [input]);
  useEffect(() => {
    let active = true;
    setBase([]);
    setError("");
    if (date)
      void publishedDates(date)
        .then((d) => (d[0] ? weekRows(d[0]) : []))
        .then((result) => {
          if (active) setBase(result);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [date]);
  const issues = useMemo(() => conflicts(rows), [rows]);
  const before = new Set(base.map(signature)),
    after = new Set(rows.map(signature));
  const added = rows.filter((r) => !before.has(signature(r))),
    removed = base.filter((r) => !after.has(signature(r)));
  const blocked = [...issues.values()].some((list) => list.some((x) => /Duplicate|Invalid|Missing/.test(x)));
  const matches = (filter === "Removed" ? removed : filter === "Added" ? added : rows).filter(
    (r) =>
      (filter !== "Review" || issues.has(r.id)) &&
      fields.some((f) => r[f].toLowerCase().includes(search.toLowerCase())),
  );
  const start = Math.min(page, Math.max(0, Math.ceil(matches.length / 25) - 1)) * 25;
  function edit(r: TimetableClass, patch: Partial<TimetableClass>) {
    setRows(rows.map((t) => (t.id === r.id ? { ...r, ...patch, confidence: "high" as const } : t)));
  }
  if (!input.length) return <p role="alert">No classes detected. Check the file format.</p>;
  return (
    <section className="panel review">
      <h2>Review timetable · {rows.length} periods</h2>
      <p>
        {issues.size} need review · {added.length} added · {removed.length} removed compared with the schedule on{" "}
        {date || "the selected date"}. Changes appear as a removal and an addition.
      </p>
      {error && <p role="alert">Comparison unavailable. {error}</p>}
      <div className="tools">
        {["All", "Review", "Added", "Removed"].map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => {
              setFilter(f);
              setPage(0);
            }}
          >
            {f}
          </button>
        ))}
        <input
          placeholder="Search rows"
          aria-label="Search rows"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Checks",
                "Day",
                "Slot",
                "Section",
                "Course code",
                "Course",
                "Teacher code",
                "Teacher",
                "Room",
                "Department",
                "Programme",
                "Type",
                "Action",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matches.slice(start, start + 25).map((r) => (
              <tr key={r.id}>
                <td>{issues.get(r.id)?.join(", ") || "—"}</td>
                <td>
                  <select
                    aria-label="Day"
                    disabled={filter === "Removed"}
                    value={r.dayOfWeek}
                    onChange={(e) => edit(r, { dayOfWeek: +e.target.value })}
                  >
                    {days.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                </td>
                {fields.map((f) => (
                  <td key={f}>
                    <input
                      aria-label={f}
                      disabled={filter === "Removed"}
                      value={r[f]}
                      onChange={(e) => edit(r, { [f]: e.target.value })}
                    />
                  </td>
                ))}
                <td>
                  <select
                    aria-label="Type"
                    disabled={filter === "Removed"}
                    value={r.lectureType}
                    onChange={(e) => edit(r, { lectureType: e.target.value as TimetableClass["lectureType"] })}
                  >
                    <option>Lecture</option>
                    <option>Lab</option>
                  </select>
                </td>
                <td>
                  {filter !== "Removed" && (
                    <button onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>Remove</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="tools">
        <button disabled={!start} onClick={() => setPage(start / 25 - 1)}>
          Previous
        </button>
        {matches.length ? start + 1 : 0}–{Math.min(start + 25, matches.length)} of {matches.length}
        <button disabled={start + 25 >= matches.length} onClick={() => setPage(start / 25 + 1)}>
          Next
        </button>
        <button
          onClick={() => {
            setSearch("");
            setFilter("All");
            setPage(0);
            setRows([
              {
                ...input[0],
                id: crypto.randomUUID(),
                section: "",
                subjectCode: "",
                subjectName: "",
                room: "",
                teacherCode: "",
                teacherName: "",
                programme: "",
                department: "",
                confidence: "review",
              },
              ...rows,
            ]);
          }}
        >
          Add period
        </button>
        <button onClick={() => setRows(input)}>Reset edits</button>
        <button
          className="primary"
          disabled={busy || blocked || !date || !rows.length || !!error}
          onClick={() => {
            if (
              confirm(
                "Publish " +
                  rows.length +
                  " periods from " +
                  date +
                  "? " +
                  issues.size +
                  " flagged rows. This replaces the schedule for that date.",
              )
            )
              void publish(rows);
          }}
        >
          Publish timetable
        </button>
      </div>
      {blocked && (
        <p role="alert">Resolve duplicate rows, invalid times and missing course or section fields first.</p>
      )}
    </section>
  );
}
