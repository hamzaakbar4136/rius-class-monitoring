"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Plus, UserRound } from "lucide-react";
import { db, type AppRole, type AppUser } from "@/lib/db";
import { createAppUser, getLocalSession } from "@/lib/auth";

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AppRole>("monitor");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const session = getLocalSession();
    if (session?.role !== "admin") {
      window.location.replace(session ? "/monitor" : "/login");
      return;
    }
    void refreshUsers();
  }, []);

  async function refreshUsers() {
    setUsers(await db.appUsers.orderBy("createdAt").reverse().toArray());
  }

  async function addUser(event: React.FormEvent) {
    event.preventDefault();
    try {
      await createAppUser(name, email, password, role);
      setName("");
      setEmail("");
      setPassword("");
      setRole("monitor");
      setMessage("User created.");
      await refreshUsers();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create user.");
    }
  }

  async function setActive(user: AppUser, active: boolean) {
    await db.appUsers.update(user.id, { active });
    await refreshUsers();
  }

  return (
    <main className="admin-users-page">
      <header className="admin-users-header">
        <a className="admin-users-back" href="/admin/timetable" aria-label="Back to timetable"><ArrowLeft size={20} /></a>
        <div><p className="eyebrow">Administration</p><h1>Users and roles</h1></div>
      </header>

      <section className="admin-users-content">
        <form className="create-user-card" onSubmit={addUser}>
          <div className="create-user-title"><Plus size={18} /><strong>Create account</strong></div>
          <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
          <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Password<input type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <label>Role
            <select value={role} onChange={(event) => setRole(event.target.value as AppRole)}>
              <option value="monitor">Monitoring team</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <button type="submit">Create user</button>
          {message && <p className="create-user-message">{message}</p>}
        </form>

        <div className="user-list">
          {users.map((user) => (
            <article className="user-card" key={user.id}>
              <div className="user-avatar"><UserRound size={20} /></div>
              <div><strong>{user.name}</strong><span>{user.email}</span></div>
              <span className="user-role">{user.role === "admin" ? "Admin" : "Monitoring team"}</span>
              <button onClick={() => setActive(user, !user.active)}>{user.active ? "Deactivate" : "Activate"}</button>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
