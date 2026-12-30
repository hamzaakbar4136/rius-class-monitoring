const assert = require("node:assert/strict");
const ts = require("typescript");
const academic = {};
const source = require("node:fs").readFileSync("src/lib/academic.ts", "utf8");
new Function("exports", ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }))(
  academic,
);
const { campusDate, currentSlot, standardSlots, conflicts, counts, locationFor, offset } = academic;
assert.equal(campusDate(new Date("2026-12-28T20:00:00Z")), "2026-12-29");
assert.equal(offset("2026-01-01", -1), "2025-12-31");
assert.equal(currentSlot(standardSlots, new Date("2026-12-29T04:30:00Z")), "9:30-10:30");
assert.equal(currentSlot(standardSlots, new Date("2026-12-29T08:40:00Z")), undefined);
assert.deepEqual(locationFor("F-214"), { building: "F" });
const row = {
  id: "a",
  teacherCode: "A",
  section: "SE",
  subjectCode: "CS",
  dayOfWeek: 1,
  room: "B1",
  slot: "8:30-9:30",
};
const overlap = { ...row, id: "b", subjectCode: "B", slot: "9:00-10:00", section: "IT" };
assert.deepEqual(conflicts([row, overlap]).get("a"), ["Room clash", "Teacher clash"]);
assert.equal(conflicts([row, { ...overlap, slot: "9:30-10:30" }]).size, 0);
assert.equal(conflicts([row, { ...overlap, dayOfWeek: 2 }]).size, 0);
assert.equal(conflicts([row, { ...row, id: "c", section: "IT" }]).size, 0);
assert.deepEqual(conflicts([row, { ...row, id: "b" }]).get("a"), ["Duplicate"]);
assert.deepEqual(counts(["Present", "Late", "Absent", "Unchecked"].map((status) => ({ status }))), {
  total: 4,
  Present: 1,
  Late: 1,
  Absent: 1,
  Unchecked: 1,
  completion: 75,
});
assert.equal(academic.campusTime(new Date("2026-12-30T19:03:00Z")), "00:03");
console.log("Academic checks passed");
