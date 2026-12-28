const assert = require("node:assert/strict");
const ts = require("typescript");
const source = require("node:fs").readFileSync("src/lib/timetable-page.ts","utf8");
const compiled = ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020});
const parser = {};
new Function("exports","crypto",compiled)(parser,require("node:crypto"));
const p = (text,x,y,width=40) => ({text,x,y,width});
const parse = (...items) => parser.parseTimetablePage(items,"2026-01-01",1);
const rows = parse(p("Monday",110,300),p("Tuesday",240,300),
  p("08:30",0,200,20),p("–",20,200,5),p("09:30",25,200,20),
  p("FA26-BSCS-A",110,215),p("SP26-BSCS-B",240,215),
  p("DSA Data Structures",110,200),p("CS101 Lab",240,200),
  p("MriaFhm B11",110,185),p("JohnDoe G12",240,185));
assert.deepEqual(rows.map(c=>[c.dayOfWeek,c.slot,c.subjectCode,c.teacherCode,c.room,c.section,c.lectureType]),[
 [1,"8:30-9:30","DSA","MriaFhm","B11","FA26-BSCS-A","Lecture"],
 [2,"8:30-9:30","CS101","JohnDoe","G12","SP26-BSCS-B","Lab"]]);
assert.equal(rows[0].subjectName,"Data Structures");
const transposed = parse(p("FA26-BSCS-A",100,350),p("8:30-9:30",110,300),p("9:30-10:30",240,300),
  p("Wed",0,200),p("DSA MriaFhm B11",110,200),p("OS JohnDoe G12",240,200));
assert.deepEqual(transposed.map(c=>[c.dayOfWeek,c.slot,c.room]),[[3,"8:30-9:30","B11"],[3,"9:30-10:30","G12"]]);
assert.equal(parse(p("Monday 8:30-9:30 FA26-BSCS-A DSA MriaFhm B11",10,100))[0].room,"B11");
assert.deepEqual(parse(),[]);
module.exports = parser;

async function checkDecemberPdfs() {
  const pdf = require("pdfjs-dist");
  async function readView(label,view) {
    const data = new Uint8Array(require("node:fs").readFileSync("Timetable - wef Dec 8 - By "+label+".pdf"));
    const doc = await pdf.getDocument({data,verbosity:0}).promise;
    const records = [];
    try {
      for(let page=1;page<=doc.numPages;page++){
        const content = await (await doc.getPage(page)).getTextContent();
        const items = content.items.filter(i=>i.str?.trim()).map(i=>({
          text:i.str.trim(), x:i.transform[4], y:i.transform[5], width:i.width, height:i.height
        }));
        records.push(...parser.parseAsc(items,"",page,view));
      }
      return records;
    } finally { await doc.destroy(); }
  }
  const records = parser.verifyClasses(await readView("Class","class"),await readView("Teacher","teacher"),await readView("Classroom","room"));
  assert.equal(records.length,1408);
  assert.equal(records.filter(r=>r.confidence==="review").length,24);
  const lab = records.filter(r=>r.section==="FA26-BSCS-A" && r.dayOfWeek===1 && r.subjectCode==="PF");
  assert.deepEqual(lab.map(r=>r.slot),["8:30-9:30","9:30-10:30","10:30-11:30"]);
  assert.ok(lab.every(r=>r.teacherName==="Muhammad Imran" && r.room==="CLab4"));
  console.log("December PDF checks passed");
}
if (process.argv.includes("--december")) checkDecemberPdfs().catch(error=>{ console.error(error); process.exitCode=1; });
