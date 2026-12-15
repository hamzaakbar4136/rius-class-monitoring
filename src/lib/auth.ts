import { db, type AppRole, type AppUser } from "./db";

const sessionKey = "rius-session";

async function hashPassword(password: string) {
  const bytes = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function ensureDefaultUsers() {
  const count = await db.appUsers.count();
  if (count > 0) return;

  const users: AppUser[] = [
    {
      id: crypto.randomUUID(),
      name: "Administrator",
      email: "admin@rius.local",
      passwordHash: await hashPassword("Admin@123"),
      role: "admin",
      active: true,
      createdAt: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      name: "Monitoring Team",
      email: "monitor@rius.local",
      passwordHash: await hashPassword("Monitor@123"),
      role: "monitor",
      active: true,
      createdAt: new Date().toISOString(),
    },
  ];
  await db.appUsers.bulkAdd(users);
}

export async function signInLocal(email: string, password: string) {
  await ensureDefaultUsers();
  const normalizedEmail = email.trim().toLowerCase();
  const user = await db.appUsers.where("email").equals(normalizedEmail).first();
  if (!user || !user.active) return null;
  if (user.passwordHash !== await hashPassword(password)) return null;

  localStorage.setItem(sessionKey, JSON.stringify({ id: user.id, name: user.name, email: user.email, role: user.role }));
  return user;
}

export function getLocalSession(): { id: string; name: string; email: string; role: AppRole } | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(sessionKey);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    localStorage.removeItem(sessionKey);
    return null;
  }
}

export function signOutLocal() {
  if (typeof window !== "undefined") localStorage.removeItem(sessionKey);
}

export async function createAppUser(name: string, email: string, password: string, role: AppRole) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await db.appUsers.where("email").equals(normalizedEmail).first();
  if (existing) throw new Error("A user with this email already exists.");

  await db.appUsers.add({
    id: crypto.randomUUID(),
    name: name.trim(),
    email: normalizedEmail,
    passwordHash: await hashPassword(password),
    role,
    active: true,
    createdAt: new Date().toISOString(),
  });
}
