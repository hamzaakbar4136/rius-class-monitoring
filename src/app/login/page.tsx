"use client";

import { useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { ensureDefaultUsers, signInLocal } from "@/lib/auth";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void ensureDefaultUsers();
  }, []);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const user = await signInLocal(email, password);
    setBusy(false);
    if (!user) {
      setMessage("Invalid email or password, or this account is inactive.");
      return;
    }
    window.location.href = user.role === "admin" ? "/admin/timetable" : "/monitor";
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={signIn}>
        <p className="eyebrow">RIUS Class Monitor</p>
        <h1>Sign in</h1>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <button type="submit" disabled={busy}><LogIn size={18} /> {busy ? "Signing in" : "Sign in"}</button>
        {message && <p className="login-message">{message}</p>}
        <div className="login-demo">
          <strong>Initial accounts</strong>
          <span>Admin: admin@rius.local / Admin@123</span>
          <span>Monitoring: monitor@rius.local / Monitor@123</span>
        </div>
      </form>
    </main>
  );
}
