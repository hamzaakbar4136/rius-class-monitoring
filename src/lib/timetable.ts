import * as pdfjs from "pdfjs-dist";
import type { TimetableClass } from "./db";
import { parseAsc, parseTimetablePage } from "./timetable-page";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

export async function parseTimetablePdf(file: File, view: "programme" | "teacher" | "room") {
  const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const classes: TimetableClass[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items.flatMap(item => "str" in item && item.str.trim() ? [{
        text: item.str.trim(), x: item.transform[4], y: item.transform[5], width: item.width, height: item.height,
      }] : []);
      classes.push(...(view === "programme" ? parseTimetablePage(items, "", pageNumber) : parseAsc(items, "", pageNumber, view) || []));
    }
    return classes;
  } finally {
    await document.destroy();
  }
}


