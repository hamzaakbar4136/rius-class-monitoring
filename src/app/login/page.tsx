"use client";

import { useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { getSupabase } from "@/lib/supabase";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setMessage("Supabase is not configured. You can continue in offline mode.");
    }
  }, []);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase) {
      setMessage("Supabase is not configured.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    window.location.href = "/monitor";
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
        <a href="/monitor">Continue offline</a>
      </form>
    </main>
  );
}
