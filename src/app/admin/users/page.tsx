"use client";

import Account from "./Account";
import { publishedDates, requireSupabase, weekRows } from "@/lib/cloud";
import PageHeader from "@/app/PageHeader";

import { useEffect, useState } from "react";
import { Plus, UserRound } from "lucide-react";
import type { AppRole } from "@/lib/db";
import {
  createAppUser,
  getAppSession,
  homePathForRole,
  listAppUsers,
  setAppUserActive,
  type AppProfile,
} from "@/lib/auth";

function roleLabel(role: AppRole) {
  if (role === "admin") return "Admin";
  if (role === "teacher") return "Teacher";
  return "Monitoring user";
}

export default function AdminUsersPage() {
  const [teachers, setTeachers] = useState<{ code: string; name: string }[]>([]);
  const [self, setSelf] = useState("");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [users, setUsers] = useState<AppProfile[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [teacherCode, setTeacherCode] = useState("");
  const [role, setRole] = useState<AppRole>("monitor");
  const [message, setMessage] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const session = await getAppSession();
        if (session?.role !== "admin") {
          window.location.replace(session ? homePathForRole(session.role) : "/login");
          return;
        }
        setSelf(session.id);
        await refreshUsers();
        const { data, error } = await requireSupabase().rpc("timetable_teachers");
        if (error?.code === "PGRST202") {
          const [latest] = await publishedDates("9999-12-31");
          if (!latest) return;
          const names = new Map<string,string>();
          for (const row of await weekRows(latest)) {
            if (row.teacherCode && !names.get(row.teacherCode)) names.set(row.teacherCode,row.teacherName);
          }
          setTeachers(Array.from(names, ([code,name]) => ({code,name})));
          return;
        }
        if (error) throw Error(error.message);
        setTeachers(data || []);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not load user accounts.");
      }
    })();
  }, []);

  async function refreshUsers() {
    setUsers(await listAppUsers());
  }

  async function addUser(event: React.FormEvent) {
    event.preventDefault();
    if (creating) return;
    if (users.some((user) => user.email.toLowerCase() === email.trim().toLowerCase())) {
      setMessage("This email already has an account. Use a different email.");
      return;
    }
    setCreating(true);
    try {
      await createAppUser(name, email, password, role, teacherCode);
      setName("");
      setEmail("");
      setPassword("");
      setTeacherCode("");
      setRole("monitor");
      setMessage("User created.");
      await refreshUsers();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create user.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleActive(user: AppProfile) {
    try {
      await setAppUserActive(user.id, !user.active);
      await refreshUsers();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update this account.");
    }
  }

  const directory = teachers
    .map((t) => ({
      ...t,
      assigned: users.find((u) => u.active && u.roles.includes("teacher") && u.teacherCode === t.code)?.id,
    }))
    .sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code));
  const matches = users.filter((user) =>
    [user.name, user.email, user.teacherCode, ...user.roles.map(roleLabel)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <main className="admin-users-page">
      <PageHeader title="Users and roles" />

      <section className="admin-users-content">
        <form className="create-user-card" onSubmit={addUser}>
          <div className="create-user-title">
            <Plus size={18} />
            <strong>Create account</strong>
          </div>
          <label>
            Role
            <select
              value={role}
              onChange={(event) => {
                setRole(event.target.value as AppRole);
                setTeacherCode("");
                if (teacherCode) setName("");
              }}
            >
              <option value="monitor">Monitoring user</option>
              <option value="teacher">Teacher</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          {role === "teacher" && (
            <label>
              Timetable teacher
              <select
                required
                value={teacherCode}
                onChange={(e) => {
                  const teacher = directory.find((t) => t.code === e.target.value);
                  setTeacherCode(e.target.value);
                  setName(teacher?.name || "");
                }}
              >
                <option value="">Choose a teacher</option>
                {directory.map((t) => (
                  <option key={t.code} value={t.code} disabled={!!t.assigned}>
                    {t.name || "Name unavailable"} · {t.code}
                    {t.assigned ? " (linked)" : ""}
                  </option>
                ))}
              </select>
              <small>
                {teachers.length
                  ? "This code determines which absences the teacher can see."
                  : "Publish a timetable with teacher codes first."}
              </small>
            </label>
          )}
          <label>
            Name
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            Email
            <input
              autoComplete="off"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Password
            <input
              autoComplete="new-password"
              placeholder="At least 8 characters"
              type="password"
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={creating}>
            {creating ? "Creating..." : "Create user"}
          </button>
          {message && (
            <p role="status" className="create-user-message">
              {message}
            </p>
          )}
        </form>

        <div className="user-list">
          <input
            type="search"
            aria-label="Search accounts"
            placeholder="Search by name, email or role"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && !matches.length && <p role="status">No matching accounts.</p>}
          {matches.map((user) => (
            <article className="user-card" key={user.id}>
              <div className="user-avatar">
                <UserRound size={20} />
              </div>
              <div>
                <strong>{user.name}</strong>
                <span>{user.email}</span>
                {user.teacherCode && <span>Teacher · {user.teacherCode}</span>}
              </div>
              <span className="user-role">{user.roles.map(roleLabel).join(", ")}</span>
              <button disabled={!self || user.id === self} onClick={() => void toggleActive(user)}>
                {user.active ? "Deactivate" : "Activate"}
              </button>
              <Account directory={directory} user={user} refresh={refreshUsers} self={user.id === self} />
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
