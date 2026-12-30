import * as pdfjs from "pdfjs-dist";
import type { TimetableClass } from "./db";
import { parseAsc, parseTimetablePage, type GridEdge } from "./timetable-page";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";

// Text items are already in page coordinates. Apply the PDF graphics
// state to the grid too, including inverted Y axes and nested transforms.
export function readGrid({ fnArray, argsArray }: Awaited<ReturnType<pdfjs.PDFPageProxy["getOperatorList"]>>) {
  const { OPS, Util } = pdfjs;
  const edges: GridEdge[] = [];
  const stack: number[][] = [];
  let matrix = [1, 0, 0, 1, 0, 0];
  function segment(x: number, y: number, u: number, v: number) {
    const [ax, ay] = Util.applyTransform([x, y], matrix);
    const [bx, by] = Util.applyTransform([u, v], matrix);
    if (Math.abs(ax - bx) < 0.5 && Math.abs(ay - by) > 5) {
      edges.push({ x: (ax + bx) / 2, bottom: Math.min(ay, by), top: Math.max(ay, by) });
    }
  }
  fnArray.forEach((op, i) => {
    const args = argsArray[i];
    if (op === OPS.save) stack.push(matrix);
    if (op === OPS.restore) matrix = stack.pop() ?? matrix;
    if (op === OPS.transform) matrix = Util.transform(matrix, args);
    if (op !== OPS.constructPath) return;
    const [commands, points] = args;
    let j = 0,
      x = 0,
      y = 0,
      startX = 0,
      startY = 0;
    for (const command of commands) {
      if (command === OPS.rectangle) {
        const left = points[j++],
          bottom = points[j++],
          w = points[j++],
          h = points[j++];
        segment(left, bottom, left, bottom + h);
        segment(left + w, bottom, left + w, bottom + h);
        startX = x = left;
        startY = y = bottom;
      } else if (command === OPS.closePath) {
        segment(x, y, startX, startY);
        x = startX;
        y = startY;
      } else if (command === OPS.moveTo || command === OPS.lineTo) {
        const u = points[j++],
          v = points[j++];
        if (command === OPS.lineTo) segment(x, y, u, v);
        else {
          startX = u;
          startY = v;
        }
        x = u;
        y = v;
      } else return; // Ignore curved artwork.
    }
  });
  return edges;
}

export async function parseTimetablePdf(file: File, view: "programme" | "teacher" | "room") {
  const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const classes: TimetableClass[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items.flatMap((item) =>
        "str" in item && item.str.trim()
          ? [
              {
                text: item.str.trim(),
                x: item.transform[4],
                y: item.transform[5],
                width: item.width,
                height: item.height,
              },
            ]
          : [],
      );
      const edges = readGrid(await page.getOperatorList());
      classes.push(
        ...(view === "programme"
          ? parseTimetablePage(items, "", pageNumber, edges)
          : parseAsc(items, "", pageNumber, view, edges) || []),
      );
      page.cleanup();
    }
    return classes;
  } finally {
    await document.destroy();
  }
}
