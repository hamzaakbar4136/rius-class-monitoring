"use client";
import PageHelp from "../PageHelp";

import { useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { getAppSession, homePathForRole, signIn } from "@/lib/auth";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void getAppSession()
      .then((session) => {
        if (active && session) window.location.replace(homePathForRole(session.role));
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : "Could not check the current session.");
      });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const user = await signIn(email, password);
      window.location.replace(homePathForRole(user.role));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <p className="eyebrow">RIUS Class Monitor</p>
        <div className="spread"><h1>Sign in</h1><PageHelp/></div>
        <label>
          Email
          <input autoComplete="username" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Password
          <input autoComplete="current-password" type={visible ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <button type="submit" disabled={busy}><LogIn size={18} /> {busy ? "Signing in" : "Sign in"}</button>
        <label className="show-password"><input type="checkbox" checked={visible} onChange={event => setVisible(event.target.checked)} /> Show password</label>
        {message && <p role="alert" className="login-message">{message}</p>}
        <div className="login-demo">
          <strong>Need an account?</strong>
          <span>Contact the system administrator.</span>
        </div>
      </form>
    </main>
  );
}
