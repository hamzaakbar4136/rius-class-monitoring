import Dexie, { type EntityTable } from "dexie";

export type SyncState = "pending" | "synced" | "conflict";
export type AppRole = "admin" | "monitor" | "teacher";

export type SyncOutboxItem = {
  attendanceOnly?:boolean;
  ownerId?:string;
  id: string;
  entity: "classRecord" | "timetableSet" | "timetableImport";
  entityId: string;
  operation: "upsert";
  payload: unknown;
  createdAt: string;
  attempts: number;
  lastAttemptAt: string | null;
  error: string | null;
};

export type TimetableImport = {
  id: string;
  effectiveFrom: string;
  perspective: "Programme" | "Teacher" | "Room";
  fileName: string;
  pageCount: number;
  createdAt: string;
  status: "draft" | "saved";
};

export type TimetableSet = {
  id: string;
  effectiveFrom: string;
  programmeFile: string;
  teacherFile: string;
  roomFile: string;
  programmePages: number;
  teacherPages: number;
  roomPages: number;
  createdAt: string;
  status: "draft" | "ready";
  detectedClasses?: number;
  syncState?: SyncState;
  syncUpdatedAt?: string;
};

export type MonitoringStatus = "Present" | "Absent" | "Late" | "Unchecked";
export type MakeupStatus = "Pending" | "Completed" | "Cancelled";
export type TimetableClass = {
  id: string;
  effectiveFrom: string;
  dayOfWeek: number;
  slot: string;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  teacherName: string;
  department: string;
  programme: string;
  section: string;
  room: string;
  lectureType: "Lecture" | "Lab";
  sourcePage: number;
  confidence: "high" | "review";
};

export type ClassRecord = {
  id: string;
  date: string;
  slot: string;
  subjectName: string;
  subjectCode: string;
  teacherCode: string;
  teacherName: string;
  department: string;
  programme: string;
  section: string;
  room: string;
  lectureType: "Lecture" | "Lab";
  status: MonitoringStatus;
  reason: string;
  remarks: string;
  lateTime: string;
  makeupDate?: string;
  makeupTime?: string;
  makeupRoom?: string;
  makeupStatus?: MakeupStatus;
  reportedBy: string;
  updatedAt: string;
  syncState?: SyncState;
  syncUpdatedAt?: string;
};

export type ExcelRow = {
  id: string;
  serial: number;
  date: string;
  department: string;
  courseTitle: string;
  programme: string;
  section: string;
  resourcePerson: string;
  classTime: string;
  lectureType: string;
  room: string;
  status: string;
  remarks: string;
  makeupDate: string;
  makeupTime: string;
  makeupRooms: string;
  makeupStatus: string;
  sourceSheet: string;
  sourceRow: number;
  flags: string[];
};

export type CommitteeWorkbook = {
  id: string;
  fileName: string;
  data: ArrayBuffer;
  updatedAt: string;
};

export type ExtractedBox = {
  id: string;
  importId: string;
  page: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  corrected: boolean;
};

const db = new Dexie("rius-monitor") as Dexie & {
  timetableImports: EntityTable<TimetableImport, "id">;
  extractedBoxes: EntityTable<ExtractedBox, "id">;
  classRecords: EntityTable<ClassRecord, "id">;
  timetableSets: EntityTable<TimetableSet, "id">;
  drafts: EntityTable<{ id:string; owner:string; date:string; record:ClassRecord }, "id">;
  syncOutbox: EntityTable<SyncOutboxItem, "id">;
  excelRows: EntityTable<ExcelRow, "id">;
  timetableClasses: EntityTable<TimetableClass, "id">;
  committeeWorkbooks: EntityTable<CommitteeWorkbook, "id">;
};

db.version(1).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
});

db.version(2).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status",
});

db.version(3).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status",
  timetableSets: "id, effectiveFrom, status, createdAt",
});

db.version(4).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
});

db.version(5).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
  excelRows: "id, date, resourcePerson, status, makeupStatus, sourceSheet",
});

db.version(6).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, makeupStatus, makeupDate, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
  excelRows: "id, date, resourcePerson, status, makeupStatus, sourceSheet",
});

db.version(7).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, makeupStatus, makeupDate, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
  excelRows: "id, date, resourcePerson, status, makeupStatus, sourceSheet",
  appUsers: "id, &email, role, active, createdAt",
});

db.version(8).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, makeupStatus, makeupDate, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
  excelRows: "id, date, resourcePerson, status, makeupStatus, sourceSheet",
  appUsers: "id, &email, role, active, createdAt",
  timetableClasses: "id, effectiveFrom, dayOfWeek, slot, teacherCode, room, confidence",
});

db.version(9).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, makeupStatus, makeupDate, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
  excelRows: "id, date, resourcePerson, status, makeupStatus, sourceSheet",
  appUsers: "id, &email, role, active, createdAt",
  timetableClasses: "id, effectiveFrom, dayOfWeek, slot, teacherCode, room, confidence",
  committeeWorkbooks: "id, updatedAt",
});

db.version(10).stores({
  timetableImports: "id, effectiveFrom, perspective, status, createdAt",
  extractedBoxes: "id, importId, page, corrected",
  classRecords: "id, date, slot, teacherCode, room, status, makeupStatus, makeupDate, syncState",
  timetableSets: "id, effectiveFrom, status, createdAt, syncState",
  syncOutbox: "id, entity, entityId, createdAt, attempts",
  excelRows: "id, date, resourcePerson, status, makeupStatus, sourceSheet",
  timetableClasses: "id, effectiveFrom, dayOfWeek, slot, teacherCode, room, confidence",
  committeeWorkbooks: "id, updatedAt",
});

db.version(11).stores({drafts:"id, [owner+date]"});

export { db };
