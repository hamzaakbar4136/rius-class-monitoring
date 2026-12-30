"use client";

import { useEffect, useState, type ReactNode } from "react";
import PageHelp from "./PageHelp";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  ClipboardCheck,
  Moon,
  Sun,
  CalendarDays,
  CalendarCheck,
  FileSpreadsheet,
  Users,
  LogOut,
  GraduationCap,
} from "lucide-react";
import { getAppSession, type AppSession, signOut } from "@/lib/auth";

const pages = [
  ["/admin", "Dashboard", LayoutDashboard],
  ["/monitor", "Monitor", ClipboardCheck],
  ["/admin/timetable", "Timetable", CalendarDays],
  ["/makeups", "Makeup approvals", CalendarCheck],
  ["/admin/users", "Users", Users],
  ["/excel", "Excel export", FileSpreadsheet],
] as const;

export default function PageHeader({
  title,
  portal = "Administration",
  children,
}: {
  title: string;
  portal?: string;
  children?: ReactNode;
}) {
  const [session, setSession] = useState<AppSession | null>(null);
  const [dark, setDark] = useState(false);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    void getAppSession()
      .then(setSession)
      .catch(() => {});
    setDark(document.documentElement.dataset.theme === "dark");
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const admin = session?.role === "admin" || portal === "Administration";
  const path = usePathname();
  const [leaving, setLeaving] = useState(false);
  async function logout() {
    setLeaving(true);
    try {
      await signOut();
      window.location.replace("/login");
    } catch (error) {
      setLeaving(false);
      alert(error instanceof Error ? error.message : "Could not sign out.");
    }
  }
  return (
    <header className="page-head">
      <div className="app-bar">
        <strong>
          <GraduationCap size={24} /> RIUS
        </strong>
        {(admin || (session?.roles.includes("monitor") && session.roles.includes("teacher"))) && (
          <nav aria-label="Administration">
            {pages
              .filter(([href]) => admin || href === "/monitor")
              .map(([href, label, Icon]) => (
                <a key={href} href={href} aria-current={path === href ? "page" : undefined}>
                  <Icon size={17} />
                  {label}
                </a>
              ))}
            {session?.roles.includes("teacher") && (
              <a href="/makeup-request" aria-current={path === "/makeup-request" ? "page" : undefined}>
                My requests
              </a>
            )}
          </nav>
        )}
        <PageHelp/>
        {!online && <span role="status">Offline</span>}
        <button
          aria-label="Toggle dark mode"
          aria-pressed={dark}
          onClick={() => {
            const theme = dark ? "light" : "dark";
            localStorage.setItem("theme", theme);
            document.documentElement.dataset.theme = theme;
            setDark(!dark);
          }}
        >
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button type="button" disabled={leaving} onClick={logout}>
          <LogOut size={16} />
          {leaving ? "Signing out…" : "Sign out"}
        </button>
      </div>
      <div className="page-title">
        <div>
          <p className="eyebrow">{portal}</p>
          <h1>{title}</h1>
        </div>
        {children}
      </div>
    </header>
  );
}
