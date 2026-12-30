const assert = require("node:assert/strict");
const ts = require("typescript");
const source = require("node:fs").readFileSync("src/lib/timetable-page.ts", "utf8");
const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const parser = {};
new Function("exports", "crypto", compiled)(parser, require("node:crypto"));
const p = (text, x, y, width = 40) => ({ text, x, y, width });
const parse = (...items) => parser.parseTimetablePage(items, "2026-01-01", 1);
const rows = parse(
  p("Monday", 110, 300),
  p("Tuesday", 240, 300),
  p("08:30", 0, 200, 20),
  p("–", 20, 200, 5),
  p("09:30", 25, 200, 20),
  p("FA26-BSCS-A", 110, 215),
  p("SP26-BSCS-B", 240, 215),
  p("DSA Data Structures", 110, 200),
  p("CS101 Lab", 240, 200),
  p("MriaFhm B11", 110, 185),
  p("JohnDoe G12", 240, 185),
);
assert.deepEqual(
  rows.map((c) => [c.dayOfWeek, c.slot, c.subjectCode, c.teacherCode, c.room, c.section, c.lectureType]),
  [
    [1, "8:30-9:30", "DSA", "MriaFhm", "B11", "FA26-BSCS-A", "Lecture"],
    [2, "8:30-9:30", "CS101", "JohnDoe", "G12", "SP26-BSCS-B", "Lab"],
  ],
);
assert.equal(rows[0].subjectName, "Data Structures");
const transposed = parse(
  p("FA26-BSCS-A", 100, 350),
  p("8:30-9:30", 110, 300),
  p("9:30-10:30", 240, 300),
  p("Wed", 0, 200),
  p("DSA MriaFhm B11", 110, 200),
  p("OS JohnDoe G12", 240, 200),
);
assert.deepEqual(
  transposed.map((c) => [c.dayOfWeek, c.slot, c.room]),
  [
    [3, "8:30-9:30", "B11"],
    [3, "9:30-10:30", "G12"],
  ],
);
assert.equal(parse(p("Monday 8:30-9:30 FA26-BSCS-A DSA MriaFhm B11", 10, 100))[0].room, "B11");
assert.deepEqual(parse(), []);
// Monday spans three periods. Tuesday has two adjacent activities and
// no teacher or room labels to separate them.
const grid = [
  { ...p("Group", 120, 620), height: 32 },
  ...["Mo", "Tu", "We", "Th", "Fr"].map((day, i) => ({ ...p(day, 0, 500 - i * 100), height: 32 })),
  ...["8:30-9:30", "9:30-10:30", "10:30-11:30"].map((slot, i) => p(slot, 130 + i * 100, 560)),
  { ...p("CP", 230, 500), height: 22 },
  { ...p("A", 130, 400), height: 22 },
  { ...p("B", 280, 400), height: 22 },
];
const walls = [
  { x: 100, bottom: 50, top: 550 },
  { x: 400, bottom: 50, top: 550 },
  { x: 200, bottom: 350, top: 450 },
];
const periods = parser.parseTimetablePage(grid, "", 1, walls);
assert.deepEqual(
  periods.map((r) => r.subjectCode),
  ["CP", "CP", "CP", "A", "B", "B"],
);
assert.deepEqual(
  periods.slice(3).map((r) => r.slot),
  grid.slice(6, 9).map((p) => p.text),
);
assert.equal(parser.parseTimetablePage(grid.slice(0, 10), "", 1).length, 1);
module.exports = parser;

async function checkDecemberPdfs() {
  const pdf = require("pdfjs-dist");
  const reader = {};
  const code = ts.transpile(require("node:fs").readFileSync("src/lib/timetable.ts", "utf8"), {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  });
  new Function("exports", "require", code)(reader, (name) =>
    name === "./timetable-page" ? parser : require(name),
  );
  pdf.GlobalWorkerOptions.workerSrc = require.resolve("pdfjs-dist/build/pdf.worker.js");
  async function readView(label, view) {
    const data = require("node:fs").readFileSync("Timetable - wef Dec 8 - By " + label + ".pdf");
    const result = await reader.parseTimetablePdf({ arrayBuffer: async () => data }, view);
    console.log(view, result.length);
    return result;
  }
  const records = parser.verifyClasses(
    await readView("Class", "programme"),
    await readView("Teacher", "teacher"),
    await readView("Classroom", "room"),
  );
  assert.equal(records.length, 1420);
  assert.equal(records.filter((r) => r.confidence === "review").length, 36);
  const cp = records.filter((r) => r.subjectCode === "CP" && r.section === "FA23-BBA" && r.dayOfWeek === 1);
  assert.deepEqual(
    cp.map((r) => r.slot),
    ["8:30-9:30", "9:30-10:30", "10:30-11:30", "11:30-12:30", "12:30-13:30", "14:00-15:00", "15:00-16:00"],
  );
  for (let page = 1; page <= 6; page++) {
    const seminar = records.filter((r) => r.sourcePage === page && r.subjectCode === "Smnr" && r.dayOfWeek === 3);
    assert.deepEqual(
      seminar.map((r) => r.slot),
      ["11:30-12:30", "12:30-13:30"],
    );
  }
  const lab = records.filter((r) => r.section === "FA26-BSCS-A" && r.dayOfWeek === 1 && r.subjectCode === "PF");
  assert.deepEqual(
    lab.map((r) => r.slot),
    ["8:30-9:30", "9:30-10:30", "10:30-11:30"],
  );
  assert.ok(lab.every((r) => r.teacherName === "Muhammad Imran" && r.room === "CLab4"));
  console.log("December PDF checks passed");
}
if (process.argv.includes("--december"))
  checkDecemberPdfs().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
