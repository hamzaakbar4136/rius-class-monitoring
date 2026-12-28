"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Plus, UserRound } from "lucide-react";
import type { AppRole } from "@/lib/db";
import { createAppUser, getAppSession, homePathForRole, listAppUsers, setAppUserActive, signOut, type AppProfile } from "@/lib/auth";

function roleLabel(role: AppRole) {
  if (role === "admin") return "Admin";
  if (role === "teacher") return "Teacher";
  return "Monitoring user";
}

export default function AdminUsersPage() {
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
        await refreshUsers();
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

  return (
    <main className="admin-users-page">
      <header className="admin-users-header">
        <a className="admin-users-back" href="/admin/timetable" aria-label="Back to timetable"><ArrowLeft size={20} /></a>
        <div><p className="eyebrow">Administration</p><h1>Users and roles</h1></div>
        <button type="button" className="sync-now" onClick={() => {
          void signOut()
            .then(() => window.location.replace("/login"))
            .catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not sign out."));
        }}>Sign out</button>
      </header>

      <section className="admin-users-content">
        <form className="create-user-card" onSubmit={addUser}>
          <div className="create-user-title"><Plus size={18} /><strong>Create account</strong></div>
          <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Password<input type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <label>Role
            <select value={role} onChange={(event) => setRole(event.target.value as AppRole)}>
              <option value="monitor">Monitoring user</option>
              <option value="teacher">Teacher</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          {role === "teacher" && (
            <label>Teacher code<input value={teacherCode} onChange={(event) => setTeacherCode(event.target.value)} required /></label>
          )}
          <button type="submit">Create user</button>
          {message && <p className="create-user-message">{message}</p>}
        </form>

        <div className="user-list">
          {users.map((user) => (
            <article className="user-card" key={user.id}>
              <div className="user-avatar"><UserRound size={20} /></div>
              <div><strong>{user.name}</strong><span>{user.email}</span></div>
              <span className="user-role">{roleLabel(user.role)}</span>
              <button onClick={() => void toggleActive(user)}>{user.active ? "Deactivate" : "Activate"}</button>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
